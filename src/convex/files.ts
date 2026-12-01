import { getAuthUserId } from "@convex-dev/auth/server";
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { ConvexError, v } from "convex/values";

import { components, internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { action, internalQuery, mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { DEFAULT_FILE_QUOTA_BYTES, MAX_FILE_BYTES, attachmentMediaType } from "./attachmentConfig";
import schema from "./schema";

const fileInfo = schema.doc("userFiles").pick("_id", "_creationTime", "name", "mediaType", "size");
const storedFile = schema.doc("userFiles").pick("_id", "name", "mediaType", "size", "storageId");

async function currentUser(ctx: QueryCtx) {
  const userId = await getAuthUserId(ctx, components.auth);
  return userId ? ctx.db.get("users", userId) : null;
}

function fileUsage(user: Doc<"users">) {
  return {
    usedBytes: user.fileBytesUsed ?? 0,
    limitBytes: user.fileQuotaBytes ?? DEFAULT_FILE_QUOTA_BYTES,
    fileCount: user.fileCount ?? 0,
  };
}

export const usage = query({
  args: {},
  returns: v.union(
    v.null(),
    v.object({ usedBytes: v.number(), limitBytes: v.number(), fileCount: v.number() }),
  ),
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    return user ? fileUsage(user) : null;
  },
});

export const list = query({
  args: { paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(fileInfo),
  handler: async (ctx, { paginationOpts }) => {
    const ownerId = await getAuthUserId(ctx, components.auth);
    if (!ownerId) return { page: [], isDone: true, continueCursor: "" };
    const page = await ctx.db
      .query("userFiles")
      .withIndex("by_ownerId", (q) => q.eq("ownerId", ownerId))
      .order("desc")
      .paginate(paginationOpts);
    return {
      ...page,
      page: page.page.map(({ _id, _creationTime, name, mediaType, size }) => ({
        _id,
        _creationTime,
        name,
        mediaType,
        size,
      })),
    };
  },
});

export const upload = mutation({
  args: { filename: v.string(), bytes: v.bytes() },
  returns: fileInfo,
  handler: async (ctx, { filename, bytes }) => {
    const user = await currentUser(ctx);
    if (!user) throw new ConvexError("Sign in to upload files.");
    const name = filename.trim();
    // oxlint-disable-next-line eslint/no-control-regex -- Filenames cannot contain control characters.
    if (!name || name.length > 180 || /[\u0000-\u001f\u007f/\\]/.test(name))
      throw new ConvexError("Invalid filename.");
    const mediaType = attachmentMediaType(name);
    if (!mediaType) throw new ConvexError("This file type is not supported.");
    const size = bytes.byteLength;
    if (!size || size > MAX_FILE_BYTES)
      throw new ConvexError("Files must be nonempty and at most 5 MiB.");

    // The usage check, blob, and file record commit together. Concurrent uploads
    // for this account conflict on its usage row rather than exceeding its quota.
    const { usedBytes, limitBytes, fileCount } = fileUsage(user);
    if (size > limitBytes - usedBytes)
      throw new ConvexError("Storage quota reached. Delete files to free up space.");
    const storageId = await ctx.storage.store(new Blob([bytes], { type: mediaType }));
    const _id = await ctx.db.insert("userFiles", {
      ownerId: user._id,
      storageId,
      name,
      mediaType,
      size,
    });
    await ctx.db.patch("users", user._id, {
      fileBytesUsed: usedBytes + size,
      fileCount: fileCount + 1,
    });
    const file = await ctx.db.get("userFiles", _id);
    return { _id, _creationTime: file!._creationTime, name, mediaType, size };
  },
});

export const remove = mutation({
  args: { fileId: v.id("userFiles") },
  returns: v.null(),
  handler: async (ctx, { fileId }) => {
    const user = await currentUser(ctx);
    const file = await ctx.db.get("userFiles", fileId);
    if (!user || file?.ownerId !== user._id) throw new ConvexError("File not found.");
    const { usedBytes, fileCount } = fileUsage(user);
    await ctx.storage.delete(file.storageId);
    await ctx.db.delete("userFiles", fileId);
    await ctx.db.patch("users", user._id, {
      fileBytesUsed: usedBytes - file.size,
      fileCount: fileCount - 1,
    });
    return null;
  },
});

export const downloadTarget = internalQuery({
  args: { fileId: v.string() },
  returns: v.union(v.null(), storedFile),
  handler: async (ctx, { fileId }) => {
    const ownerId = await getAuthUserId(ctx, components.auth);
    const id = ctx.db.normalizeId("userFiles", fileId);
    if (!ownerId || !id) return null;
    const file = await ctx.db.get("userFiles", id);
    if (file?.ownerId !== ownerId) return null;
    const { _id, name, mediaType, size, storageId } = file;
    return { _id, name, mediaType, size, storageId };
  },
});

const downloadResult = v.object({ name: v.string(), bytes: v.bytes() });

export const download = action({
  args: { fileId: v.string() },
  returns: downloadResult,
  handler: async (ctx, args): Promise<{ name: string; bytes: ArrayBuffer }> => {
    const file = await ctx.runQuery(internal.files.downloadTarget, args);
    if (!file) throw new ConvexError("File not found or deleted.");
    const blob = await ctx.storage.get(file.storageId);
    if (!blob) throw new ConvexError("File not found or deleted.");
    return { name: file.name, bytes: await blob.arrayBuffer() };
  },
});

export const attachmentsForThread = internalQuery({
  args: { threadId: v.id("chatThreads"), fileIds: v.array(v.string()) },
  returns: v.array(storedFile),
  handler: async (ctx, { threadId, fileIds }) => {
    const thread = await ctx.db.get("chatThreads", threadId);
    if (!thread) return [];
    const files = await Promise.all(
      fileIds.map(async (value) => {
        const id = ctx.db.normalizeId("userFiles", value);
        const file = id && (await ctx.db.get("userFiles", id));
        if (!file || file.ownerId !== thread.ownerId) return null;
        const { _id, name, mediaType, size, storageId } = file;
        return { _id, name, mediaType, size, storageId };
      }),
    );
    return files.filter((file) => file !== null);
  },
});
