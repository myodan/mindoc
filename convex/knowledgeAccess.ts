import { getAuthUserId } from "@convex-dev/auth/server";
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import type { PaginationOptions } from "convex/server";
import { ConvexError, v } from "convex/values";

import { components } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { knowledgeRole } from "./schema";

// The entire deployment is limited to 100 collections and 100 groups. Lists
// return every permitted row; an over-limit import fails visibly instead.
const MAX_CATALOG_ROWS = 100;
const MAX_PAGE_SIZE = 100;
const MAX_NAME_LENGTH = 120;

const nullableRole = v.union(knowledgeRole, v.null());
const nullableUsername = v.union(v.string(), v.null());
const collectionRow = v.object({
  _id: v.id("knowledgeCollections"),
  name: v.string(),
  groupId: v.optional(v.id("knowledgeGroups")),
});
const groupRow = v.object({ _id: v.id("knowledgeGroups"), name: v.string() });
const memberRow = v.object({ _id: v.id("users"), username: nullableUsername });
const staffRow = memberRow.extend({ role: nullableRole });

type Reader = QueryCtx | MutationCtx;

export async function viewer(ctx: Reader): Promise<Doc<"users"> | null> {
  const userId = await getAuthUserId(ctx, components.auth);
  return userId === null ? null : await ctx.db.get("users", userId);
}

export async function requireAdmin(ctx: Reader): Promise<Doc<"users">> {
  const user = await viewer(ctx);
  if (user?.knowledgeRole !== "admin")
    throw new ConvexError("Knowledge administrator access required.");
  return user;
}

function findMembership(ctx: Reader, userId: Id<"users">, groupId: Id<"knowledgeGroups">) {
  return ctx.db
    .query("knowledgeMemberships")
    .withIndex("by_userId_and_groupId", (q) => q.eq("userId", userId).eq("groupId", groupId))
    .unique();
}

export async function canReadCollection(
  ctx: Reader,
  user: Doc<"users"> | null,
  collection: Doc<"knowledgeCollections">,
): Promise<boolean> {
  if (user?.knowledgeRole === "admin") return true;
  if (user?.knowledgeRole !== "employee") return false;
  return (
    collection.groupId === undefined ||
    (await findMembership(ctx, user._id, collection.groupId)) !== null
  );
}

export async function readableCollection(
  ctx: Reader,
  user: Doc<"users"> | null,
  collectionId: Id<"knowledgeCollections">,
): Promise<Doc<"knowledgeCollections"> | null> {
  if (!user?.knowledgeRole) return null;
  const collection = await ctx.db.get("knowledgeCollections", collectionId);
  return collection && (await canReadCollection(ctx, user, collection)) ? collection : null;
}

export async function readableVersion(
  ctx: Reader,
  user: Doc<"users"> | null,
  versionId: Id<"knowledgeVersions">,
) {
  if (!user?.knowledgeRole) return null;
  const version = await ctx.db.get("knowledgeVersions", versionId);
  if (version?.status !== "ready") return null;
  const document = await ctx.db.get("knowledgeDocuments", version.documentId);
  // Replacing a document preserves its epoch; withdrawal invalidates that epoch,
  // including historic citations even if the document is later republished.
  if (!document?.publishedVersionId || document.publicationEpoch !== version.publicationEpoch)
    return null;
  const collection = await readableCollection(ctx, user, document.collectionId);
  return collection ? { version, document, collection } : null;
}

export async function writeKnowledgeAudit(
  ctx: MutationCtx,
  event: Omit<Doc<"knowledgeAudit">, "_id" | "_creationTime" | "at">,
) {
  return await ctx.db.insert("knowledgeAudit", { ...event, at: Date.now() });
}

function checkedName(value: string) {
  const name = value.trim();
  // oxlint-disable-next-line eslint/no-control-regex -- Names cannot contain control characters.
  if (value.length > MAX_NAME_LENGTH || !name || /[\u0000-\u001f\u007f]/.test(name)) {
    throw new ConvexError(
      `Name must contain 1–${MAX_NAME_LENGTH} characters without control characters.`,
    );
  }
  return name;
}

function boundedPage(options: PaginationOptions): PaginationOptions {
  const { numItems, maximumRowsRead } = options;
  if (!Number.isSafeInteger(numItems) || numItems < 1 || numItems > MAX_PAGE_SIZE) {
    throw new ConvexError(`Page size must be between 1 and ${MAX_PAGE_SIZE}.`);
  }
  if (
    maximumRowsRead !== undefined &&
    (!Number.isSafeInteger(maximumRowsRead) || maximumRowsRead < 1)
  ) {
    throw new ConvexError("Invalid page read limit.");
  }
  // Reactive end cursors can span more rows than numItems. Keep membership
  // hydration bounded while retaining Convex's page-splitting behavior.
  const rowLimit = MAX_PAGE_SIZE * 2;
  return { ...options, maximumRowsRead: Math.min(maximumRowsRead ?? rowLimit, rowLimit) };
}

async function ensureGroup(ctx: Reader, groupId: Id<"knowledgeGroups">) {
  if (!(await ctx.db.get("knowledgeGroups", groupId)))
    throw new ConvexError("Knowledge group not found.");
}

function username(ctx: QueryCtx, userId: Id<"users">) {
  return ctx.runQuery(components.authUsername.public.getUsername, { userId });
}

function adminRange(ctx: MutationCtx) {
  return ctx.db.query("users").withIndex("by_knowledgeRole", (q) => q.eq("knowledgeRole", "admin"));
}

export const access = query({
  args: {},
  returns: v.union(v.object({ userId: v.id("users"), role: nullableRole }), v.null()),
  handler: async (ctx) => {
    const user = await viewer(ctx);
    return user && { userId: user._id, role: user.knowledgeRole ?? null };
  },
});

export const collections = query({
  args: {},
  returns: v.array(collectionRow),
  handler: async (ctx) => {
    const user = await viewer(ctx);
    if (!user?.knowledgeRole) return [];
    const rows = await ctx.db.query("knowledgeCollections").take(MAX_CATALOG_ROWS + 1);
    if (rows.length > MAX_CATALOG_ROWS)
      throw new ConvexError("Knowledge collection limit exceeded.");
    const readable = await Promise.all(rows.map((row) => canReadCollection(ctx, user, row)));
    return rows.flatMap(({ _id, name, groupId }, index) =>
      readable[index] ? [{ _id, name, groupId }] : [],
    );
  },
});

export const createCollection = mutation({
  args: { name: v.string(), groupId: v.optional(v.id("knowledgeGroups")) },
  returns: v.id("knowledgeCollections"),
  handler: async (ctx, { name, groupId }) => {
    const actor = await requireAdmin(ctx);
    const cleanName = checkedName(name);
    if (groupId !== undefined) await ensureGroup(ctx, groupId);
    const rows = await ctx.db.query("knowledgeCollections").take(MAX_CATALOG_ROWS);
    if (rows.length >= MAX_CATALOG_ROWS)
      throw new ConvexError("At most 100 knowledge collections are allowed.");
    const collectionId = await ctx.db.insert("knowledgeCollections", { name: cleanName, groupId });
    await writeKnowledgeAudit(ctx, {
      kind: "collection_created",
      actorId: actor._id,
      collectionId,
      groupId,
    });
    return collectionId;
  },
});

export const setCollectionGroup = mutation({
  args: {
    collectionId: v.id("knowledgeCollections"),
    groupId: v.union(v.id("knowledgeGroups"), v.null()),
  },
  returns: v.null(),
  handler: async (ctx, { collectionId, groupId }) => {
    const actor = await requireAdmin(ctx);
    const collection = await ctx.db.get("knowledgeCollections", collectionId);
    if (!collection) throw new ConvexError("Knowledge collection not found.");
    const nextGroup = groupId ?? undefined;
    if (nextGroup !== undefined) await ensureGroup(ctx, nextGroup);
    if (collection.groupId === nextGroup) return null;
    await ctx.db.patch("knowledgeCollections", collectionId, { groupId: nextGroup });
    await writeKnowledgeAudit(ctx, {
      kind: "collection_policy_changed",
      actorId: actor._id,
      collectionId,
      groupId: nextGroup,
    });
    return null;
  },
});

export const createGroup = mutation({
  args: { name: v.string() },
  returns: v.id("knowledgeGroups"),
  handler: async (ctx, { name }) => {
    const actor = await requireAdmin(ctx);
    const cleanName = checkedName(name);
    const rows = await ctx.db.query("knowledgeGroups").take(MAX_CATALOG_ROWS);
    if (rows.length >= MAX_CATALOG_ROWS)
      throw new ConvexError("At most 100 knowledge groups are allowed.");
    const groupId = await ctx.db.insert("knowledgeGroups", { name: cleanName });
    await writeKnowledgeAudit(ctx, { kind: "group_created", actorId: actor._id, groupId });
    return groupId;
  },
});

export const groups = query({
  args: {},
  returns: v.array(groupRow),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const rows = await ctx.db.query("knowledgeGroups").take(MAX_CATALOG_ROWS + 1);
    if (rows.length > MAX_CATALOG_ROWS) throw new ConvexError("Knowledge group limit exceeded.");
    return rows.map(({ _id, name }) => ({ _id, name }));
  },
});

export const staff = query({
  args: { paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(staffRow),
  handler: async (ctx, { paginationOpts }) => {
    await requireAdmin(ctx);
    const result = await ctx.db.query("users").paginate(boundedPage(paginationOpts));
    const page = await Promise.all(
      result.page.map(async (user) => ({
        _id: user._id,
        username: await username(ctx, user._id),
        role: user.knowledgeRole ?? null,
      })),
    );
    return { ...result, page };
  },
});

export const setStaffRole = mutation({
  args: { userId: v.id("users"), role: nullableRole },
  returns: v.null(),
  handler: async (ctx, { userId, role }) => {
    const actor = await requireAdmin(ctx);
    const user = await ctx.db.get("users", userId);
    if (!user) throw new ConvexError("User not found.");
    const nextRole = role ?? undefined;
    if (user.knowledgeRole === nextRole) return null;
    // This indexed range read and the role write share the same transaction,
    // so concurrent demotions cannot both treat each other as the remaining admin.
    if (user.knowledgeRole === "admin" && (await adminRange(ctx).take(2)).length < 2) {
      throw new ConvexError("Cannot remove the last knowledge administrator.");
    }
    await ctx.db.patch("users", userId, { knowledgeRole: nextRole });
    await writeKnowledgeAudit(ctx, {
      kind: "staff_changed",
      actorId: actor._id,
      subjectId: userId,
    });
    return null;
  },
});

export const groupMembers = query({
  args: { groupId: v.id("knowledgeGroups"), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(memberRow),
  handler: async (ctx, { groupId, paginationOpts }) => {
    await requireAdmin(ctx);
    await ensureGroup(ctx, groupId);
    const result = await ctx.db
      .query("knowledgeMemberships")
      .withIndex("by_groupId_and_userId", (q) => q.eq("groupId", groupId))
      .paginate(boundedPage(paginationOpts));
    const page = await Promise.all(
      result.page.map(async ({ userId }) => ({
        _id: userId,
        username: await username(ctx, userId),
      })),
    );
    return { ...result, page };
  },
});

export const setGroupMember = mutation({
  args: { groupId: v.id("knowledgeGroups"), userId: v.id("users"), member: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { groupId, userId, member }) => {
    const actor = await requireAdmin(ctx);
    await ensureGroup(ctx, groupId);
    if (!(await ctx.db.get("users", userId))) throw new ConvexError("User not found.");
    const membership = await findMembership(ctx, userId, groupId);
    if (member && !membership) await ctx.db.insert("knowledgeMemberships", { userId, groupId });
    else if (!member && membership) await ctx.db.delete("knowledgeMemberships", membership._id);
    else return null;
    await writeKnowledgeAudit(ctx, {
      kind: "membership_changed",
      actorId: actor._id,
      subjectId: userId,
      groupId,
    });
    return null;
  },
});

// Deployment operators must confirm control of the intended account over a
// trusted channel and verify its actual users row ID before running this.
// A self-selected username is not proof of identity or employment.
export const bootstrap = internalMutation({
  args: { userId: v.id("users") },
  returns: v.null(),
  handler: async (ctx, { userId }) => {
    if (await adminRange(ctx).first())
      throw new ConvexError("A knowledge administrator already exists.");
    const priorBootstrap = await ctx.db
      .query("knowledgeAudit")
      .withIndex("by_kind", (q) => q.eq("kind", "bootstrap"))
      .first();
    if (priorBootstrap)
      throw new ConvexError("Knowledge administrator bootstrap has already been used.");
    if (!(await ctx.db.get("users", userId))) throw new ConvexError("User not found.");
    await ctx.db.patch("users", userId, { knowledgeRole: "admin" });
    await writeKnowledgeAudit(ctx, { kind: "bootstrap", subjectId: userId });
    return null;
  },
});
