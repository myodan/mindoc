import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";

import { components } from "./_generated/api";
import { internalMutation, query } from "./_generated/server";
import { writeKnowledgeAudit } from "./knowledgeAccess";

// Check for the first account in the same transaction that creates it.
export const createUser = internalMutation({
  args: {
    method: v.object({
      name: v.literal("usernamePassword"),
      profile: v.object({}),
    }),
  },
  returns: v.id("users"),
  handler: async (ctx) => {
    const firstSignup = (await ctx.db.query("users").first()) === null;
    const userId = await ctx.db.insert("users", firstSignup ? { knowledgeRole: "admin" } : {});
    if (firstSignup) {
      await writeKnowledgeAudit(ctx, { kind: "first_admin_granted", subjectId: userId });
    }
    return userId;
  },
});

export const currentUsername = query({
  args: {},
  returns: v.union(v.string(), v.null()),
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx, components.auth);
    if (userId === null) return null;
    return await ctx.runQuery(components.authUsername.public.getUsername, { userId });
  },
});
