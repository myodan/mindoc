import { getAuthUserId } from "@convex-dev/auth/server";
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import type { PaginationOptions } from "convex/server";
import { ConvexError, v } from "convex/values";

import { components } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { knowledgeCollectionPolicy, knowledgeRole } from "./schema";

// The entire deployment is limited to 100 collections and 100 groups. Lists
// return every permitted row; an over-limit import fails visibly instead.
const MAX_CATALOG_ROWS = 100;
const MAX_PAGE_SIZE = 100;
const MAX_NAME_LENGTH = 120;
const PICKER_LIMIT = 20;

const nullableRole = v.union(knowledgeRole, v.null());
const nullableText = v.union(v.string(), v.null());
const collectionRow = v.object({ _id: v.id("knowledgeCollections"), name: v.string() });
const groupRow = v.object({ _id: v.id("knowledgeGroups"), name: v.string() });
const memberRow = v.object({ _id: v.id("users"), username: nullableText, name: nullableText });
const staffRow = memberRow.extend({ role: nullableRole });

type Reader = QueryCtx | MutationCtx;
type Policy = NonNullable<Doc<"knowledgeCollections">["accessPolicy"]>;
type Collection = Doc<"knowledgeCollections">;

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

function policyOf(collection: Collection): Policy {
  return (
    collection.accessPolicy ?? {
      allStaff: collection.groupId === undefined,
      groupIds: collection.groupId === undefined ? [] : [collection.groupId],
    }
  );
}

function userMemberships(ctx: Reader, userId: Id<"users">) {
  return ctx.db
    .query("knowledgeMemberships")
    .withIndex("by_userId_and_groupId", (q) => q.eq("userId", userId))
    .take(MAX_CATALOG_ROWS + 1);
}

function collectionGrants(ctx: Reader, collectionId: Id<"knowledgeCollections">) {
  return ctx.db
    .query("knowledgeCollectionGrants")
    .withIndex("by_collectionId_and_userId", (q) => q.eq("collectionId", collectionId));
}

function findDirectGrant(
  ctx: Reader,
  collectionId: Id<"knowledgeCollections">,
  userId: Id<"users">,
) {
  return ctx.db
    .query("knowledgeCollectionGrants")
    .withIndex("by_collectionId_and_userId", (q) =>
      q.eq("collectionId", collectionId).eq("userId", userId),
    )
    .unique();
}

async function canReadCollection(ctx: Reader, user: Doc<"users">, collection: Collection) {
  if (user.knowledgeRole === "admin") return true;
  if (user.knowledgeRole !== "employee") return false;
  const { allStaff, groupIds } = policyOf(collection);
  if (allStaff) return true;
  const [direct, memberships] = await Promise.all([
    findDirectGrant(ctx, collection._id, user._id),
    groupIds.length ? userMemberships(ctx, user._id) : [],
  ]);
  return direct !== null || memberships.some(({ groupId }) => groupIds.includes(groupId));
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

async function checkedGroups(ctx: Reader, ids: Array<Id<"knowledgeGroups">>) {
  if (ids.length > MAX_CATALOG_ROWS) throw new ConvexError("Too many departments selected.");
  const groupIds = [...new Set(ids)].sort();
  await Promise.all(groupIds.map((id) => ensureGroup(ctx, id)));
  return groupIds;
}

async function checkedPolicy(ctx: Reader, { allStaff, groupIds }: Policy): Promise<Policy> {
  return { allStaff, groupIds: allStaff ? [] : await checkedGroups(ctx, groupIds) };
}

async function catalog(ctx: Reader) {
  const rows = await ctx.db.query("knowledgeCollections").take(MAX_CATALOG_ROWS + 1);
  if (rows.length > MAX_CATALOG_ROWS) throw new ConvexError("Knowledge collection limit exceeded.");
  return rows;
}

function username(ctx: QueryCtx, userId: Id<"users">) {
  return ctx.runQuery(components.authUsername.public.getUsername, { userId });
}

async function accountRow(ctx: QueryCtx, userId: Id<"users">, name?: string) {
  return { _id: userId, username: await username(ctx, userId), name: name ?? null };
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

export async function readableCollections(ctx: Reader, user: Doc<"users"> | null) {
  if (!user?.knowledgeRole) return [];
  const rows = await catalog(ctx);
  if (user.knowledgeRole === "admin") return rows.map(({ _id, name }) => ({ _id, name }));
  const [memberships, directGrants] = await Promise.all([
    userMemberships(ctx, user._id),
    ctx.db
      .query("knowledgeCollectionGrants")
      .withIndex("by_userId_and_collectionId", (q) => q.eq("userId", user._id))
      .take(MAX_CATALOG_ROWS + 1),
  ]);
  const departments = new Set(memberships.map(({ groupId }) => groupId));
  const direct = new Set(directGrants.map(({ collectionId }) => collectionId));
  return rows.flatMap((row) => {
    const { allStaff, groupIds } = policyOf(row);
    return allStaff || direct.has(row._id) || groupIds.some((id) => departments.has(id))
      ? [{ _id: row._id, name: row.name }]
      : [];
  });
}

export const collections = query({
  args: {},
  returns: v.array(collectionRow),
  handler: async (ctx) => readableCollections(ctx, await viewer(ctx)),
});

export const collectionPolicies = query({
  args: {},
  returns: v.array(collectionRow.extend({ policy: knowledgeCollectionPolicy })),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return (await catalog(ctx)).map((row) => ({
      _id: row._id,
      name: row.name,
      policy: policyOf(row),
    }));
  },
});

export const createCollection = mutation({
  args: { name: v.string(), policy: v.optional(knowledgeCollectionPolicy) },
  returns: v.id("knowledgeCollections"),
  handler: async (ctx, { name, policy }) => {
    const actor = await requireAdmin(ctx);
    const cleanName = checkedName(name);
    const accessPolicy = await checkedPolicy(ctx, policy ?? { allStaff: true, groupIds: [] });
    const rows = await ctx.db.query("knowledgeCollections").take(MAX_CATALOG_ROWS);
    if (rows.length >= MAX_CATALOG_ROWS)
      throw new ConvexError("At most 100 knowledge collections are allowed.");
    const collectionId = await ctx.db.insert("knowledgeCollections", {
      name: cleanName,
      accessPolicy,
    });
    await writeKnowledgeAudit(ctx, {
      kind: "collection_created",
      actorId: actor._id,
      collectionId,
    });
    return collectionId;
  },
});

export const setCollectionPolicy = mutation({
  args: {
    collectionId: v.id("knowledgeCollections"),
    policy: knowledgeCollectionPolicy,
  },
  returns: v.null(),
  handler: async (ctx, { collectionId, policy }) => {
    const actor = await requireAdmin(ctx);
    const collection = await ctx.db.get("knowledgeCollections", collectionId);
    if (!collection) throw new ConvexError("Knowledge collection not found.");
    const next = await checkedPolicy(ctx, policy);
    const current = policyOf(collection);
    if (
      current.allStaff === next.allStaff &&
      current.groupIds.length === next.groupIds.length &&
      current.groupIds.every((id, index) => id === next.groupIds[index])
    )
      return null;
    await ctx.db.patch("knowledgeCollections", collectionId, {
      accessPolicy: next,
      groupId: undefined,
    });
    await writeKnowledgeAudit(ctx, {
      kind: "collection_policy_changed",
      actorId: actor._id,
      collectionId,
    });
    return null;
  },
});

export const directCollectionUsers = query({
  args: { collectionId: v.id("knowledgeCollections"), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(memberRow),
  handler: async (ctx, { collectionId, paginationOpts }) => {
    await requireAdmin(ctx);
    const result = await collectionGrants(ctx, collectionId).paginate(boundedPage(paginationOpts));
    const page = await Promise.all(
      result.page.map(async ({ userId }) =>
        accountRow(ctx, userId, (await ctx.db.get("users", userId))?.name),
      ),
    );
    return { ...result, page };
  },
});

export const setDirectCollectionUser = mutation({
  args: { collectionId: v.id("knowledgeCollections"), userId: v.id("users"), granted: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { collectionId, userId, granted }) => {
    const actor = await requireAdmin(ctx);
    const collection = await ctx.db.get("knowledgeCollections", collectionId);
    if (!collection) throw new ConvexError("Knowledge collection not found.");
    const grant = await findDirectGrant(ctx, collectionId, userId);
    if (granted && !grant) {
      if ((await ctx.db.get("users", userId))?.knowledgeRole !== "employee")
        throw new ConvexError("Direct access requires an approved staff account.");
      await ctx.db.insert("knowledgeCollectionGrants", { collectionId, userId });
    } else if (!granted && grant) {
      await ctx.db.delete("knowledgeCollectionGrants", grant._id);
    } else return null;
    await writeKnowledgeAudit(ctx, {
      kind: granted ? "collection_user_granted" : "collection_user_revoked",
      actorId: actor._id,
      subjectId: userId,
      collectionId,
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

export const searchGroups = query({
  args: { text: v.string() },
  returns: v.array(groupRow),
  handler: async (ctx, { text }) => {
    await requireAdmin(ctx);
    if (text.length > MAX_NAME_LENGTH) throw new ConvexError("Search text is too long.");
    const term = text.trim().toLowerCase();
    const rows = await ctx.db.query("knowledgeGroups").take(MAX_CATALOG_ROWS + 1);
    if (rows.length > MAX_CATALOG_ROWS) throw new ConvexError("Knowledge group limit exceeded.");
    return rows
      .filter(({ name }) => name.toLowerCase().includes(term))
      .slice(0, PICKER_LIMIT)
      .map(({ _id, name }) => ({ _id, name }));
  },
});

export const searchStaff = query({
  args: {
    text: v.string(),
    target: v.union(
      v.object({ collectionId: v.id("knowledgeCollections") }),
      v.object({ groupId: v.id("knowledgeGroups") }),
    ),
  },
  returns: v.array(memberRow),
  handler: async (ctx, { text, target }) => {
    await requireAdmin(ctx);
    if (text.length > MAX_NAME_LENGTH) throw new ConvexError("Search text is too long.");
    const term = text.trim();
    const roles = "groupId" in target ? (["employee", "admin"] as const) : (["employee"] as const);
    const [matched, usernameId] = await Promise.all([
      Promise.all(
        roles.map((role) =>
          term
            ? ctx.db
                .query("users")
                .withSearchIndex("search_name", (q) =>
                  q.search("name", term).eq("knowledgeRole", role),
                )
                .take(PICKER_LIMIT)
            : ctx.db
                .query("users")
                .withIndex("by_knowledgeRole", (q) => q.eq("knowledgeRole", role))
                .take(PICKER_LIMIT),
        ),
      ),
      term
        ? ctx.runQuery(components.authUsername.public.getUserIdByUsername, { username: term })
        : null,
    ]);
    const exact = new Set([
      ctx.db.normalizeId("users", term),
      usernameId && ctx.db.normalizeId("users", usernameId),
    ]);
    const exactUsers = await Promise.all(
      [...exact].map((id) => (id ? ctx.db.get("users", id) : null)),
    );
    const candidates = new Map<Id<"users">, Doc<"users">>();
    for (const user of [...exactUsers, ...matched.flat()]) {
      if (
        user?.knowledgeRole === "employee" ||
        (user?.knowledgeRole === "admin" && "groupId" in target)
      )
        candidates.set(user._id, user);
    }
    const available = await Promise.all(
      [...candidates.values()].map(async (user) => {
        const assigned =
          "groupId" in target
            ? await findMembership(ctx, user._id, target.groupId)
            : await findDirectGrant(ctx, target.collectionId, user._id);
        return assigned ? null : user;
      }),
    );
    return await Promise.all(
      available
        .filter((user) => user !== null)
        .slice(0, PICKER_LIMIT)
        .map((user) => accountRow(ctx, user._id, user.name)),
    );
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
        ...(await accountRow(ctx, user._id, user.name)),
        role: user.knowledgeRole ?? null,
      })),
    );
    return { ...result, page };
  },
});

export const staffProfile = query({
  args: { userId: v.id("users") },
  returns: v.union(
    v.null(),
    v.object({ name: nullableText, groupIds: v.array(v.id("knowledgeGroups")) }),
  ),
  handler: async (ctx, { userId }) => {
    await requireAdmin(ctx);
    const user = await ctx.db.get("users", userId);
    if (!user) return null;
    const memberships = await userMemberships(ctx, userId);
    return { name: user.name ?? null, groupIds: memberships.map(({ groupId }) => groupId) };
  },
});

export const setStaffProfile = mutation({
  args: {
    userId: v.id("users"),
    name: v.optional(nullableText),
    groupIds: v.optional(v.array(v.id("knowledgeGroups"))),
  },
  returns: v.null(),
  handler: async (ctx, { userId, name, groupIds }) => {
    const actor = await requireAdmin(ctx);
    const user = await ctx.db.get("users", userId);
    if (!user) throw new ConvexError("User not found.");
    if (groupIds !== undefined) {
      const nextGroups = new Set(await checkedGroups(ctx, groupIds));
      const current = await userMemberships(ctx, userId);
      if (current.length > MAX_CATALOG_ROWS)
        throw new ConvexError("Department membership limit exceeded.");
      for (const membership of current) {
        if (nextGroups.delete(membership.groupId)) continue;
        await ctx.db.delete("knowledgeMemberships", membership._id);
        await writeKnowledgeAudit(ctx, {
          kind: "membership_changed",
          actorId: actor._id,
          subjectId: userId,
          groupId: membership.groupId,
        });
      }
      for (const groupId of nextGroups) {
        await ctx.db.insert("knowledgeMemberships", { userId, groupId });
        await writeKnowledgeAudit(ctx, {
          kind: "membership_changed",
          actorId: actor._id,
          subjectId: userId,
          groupId,
        });
      }
    }
    if (name !== undefined) {
      const nextName = name === null ? undefined : checkedName(name);
      if (user.name !== nextName) {
        await ctx.db.patch("users", userId, { name: nextName });
        await writeKnowledgeAudit(ctx, {
          kind: "staff_profile_changed",
          actorId: actor._id,
          subjectId: userId,
        });
      }
    }
    return null;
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
      result.page.map(async ({ userId }) =>
        accountRow(ctx, userId, (await ctx.db.get("users", userId))?.name),
      ),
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
