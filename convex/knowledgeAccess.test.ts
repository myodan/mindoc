import { registerUsername } from "@convex-dev/auth/components/username/test";
import { registerCore, sessionIdentity } from "@convex-dev/auth/test";
import { convexTest } from "convex-test";
import { createFunctionHandle } from "convex/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { api, components, internal } from "./_generated/api";
import { readableCollection, readableVersion, viewer } from "./knowledgeAccess";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "./_generated/*.js", "!./**/*.test.ts"]);
const knowledge = api.knowledgeAccess;
const paginationOpts = { cursor: null, numItems: 10 };
const cloudUrl = "https://knowledge-test.convex.cloud";

beforeEach(() => {
  vi.stubEnv("CONVEX_CLOUD_URL", cloudUrl);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function setup() {
  const t = convexTest(schema, modules);
  registerCore(t);
  registerUsername(t);

  // Exercise the real Auth session and username components without hashing a password.
  async function createAccount(username: string) {
    const tokens = await t.run(async (ctx) => {
      const signupTokens = await ctx.runMutation(
        components.auth.public._internal_dangerous_signUp,
        {
          claims: { method: "usernamePassword", profile: {} },
          componentPath: "authPassword",
          createUserHandle: await createFunctionHandle(internal.users.createUser),
          accessTokenTtlSeconds: 300,
          refreshInactivityTimeoutSeconds: 3600,
          sessionMaxLifetimeSeconds: 86400,
        },
      );
      const result = await ctx.runMutation(components.authUsername.public.setUsername, {
        userId: signupTokens.userId,
        username,
      });
      if (!result.success) throw new Error(`Could not register fixture username ${username}.`);
      return signupTokens;
    });
    const identity = t.withIdentity({
      ...sessionIdentity(tokens),
      issuer: `${cloudUrl}/components/auth`,
    });
    const access = await identity.query(knowledge.access);
    if (!access) throw new Error(`Could not resolve the fixture session for ${username}.`);
    return { identity, userId: access.userId };
  }

  const { identity: admin, userId: adminId } = await createAccount("first-admin");
  await t.mutation(internal.knowledgeAccess.bootstrap, { userId: adminId });
  const { identity: employee, userId: employeeId } = await createAccount("other-account");
  return { t, admin, adminId, employee, employeeId };
}

test("knowledge approval and group policies gate existing sessions", async () => {
  const { t, admin, employee, employeeId } = await setup();
  const groupId = await admin.mutation(knowledge.createGroup, { name: " Engineering " });
  const general = await admin.mutation(knowledge.createCollection, { name: "All staff" });
  const restricted = await t.run((ctx) =>
    ctx.db.insert("knowledgeCollections", { name: "Runbooks", groupId }),
  );
  expect(await admin.query(knowledge.groups)).toEqual([{ _id: groupId, name: "Engineering" }]);
  expect(await admin.query(knowledge.collections)).toEqual([
    { _id: general, name: "All staff" },
    { _id: restricted, name: "Runbooks" },
  ]);
  expect(await t.query(knowledge.access)).toBeNull();
  expect(await t.query(knowledge.collections)).toEqual([]);
  expect(await employee.query(knowledge.access)).toEqual({ userId: employeeId, role: null });
  expect(await employee.query(knowledge.collections)).toEqual([]);
  expect((await admin.query(knowledge.staff, { paginationOpts })).page).toContainEqual({
    _id: employeeId,
    username: "other-account",
    name: null,
    role: null,
  });

  await admin.mutation(knowledge.setStaffRole, { userId: employeeId, role: "employee" });
  expect(await employee.query(knowledge.collections)).toEqual([
    { _id: general, name: "All staff" },
  ]);
  await expect(employee.query(knowledge.staff, { paginationOpts })).rejects.toThrow(
    /administrator access required/i,
  );
  await expect(employee.query(knowledge.groups)).rejects.toThrow(/administrator access required/i);
  await expect(employee.query(knowledge.groupMembers, { groupId, paginationOpts })).rejects.toThrow(
    /administrator access required/i,
  );
  await expect(
    employee.mutation(knowledge.setGroupMember, { groupId, userId: employeeId, member: true }),
  ).rejects.toThrow(/administrator access required/i);
  await expect(
    employee.mutation(knowledge.setStaffRole, { userId: employeeId, role: "admin" }),
  ).rejects.toThrow(/administrator access required/i);

  await admin.mutation(knowledge.setGroupMember, { groupId, userId: employeeId, member: true });
  await admin.mutation(knowledge.setGroupMember, { groupId, userId: employeeId, member: true });
  expect((await admin.query(knowledge.groupMembers, { groupId, paginationOpts })).page).toEqual([
    { _id: employeeId, username: "other-account", name: null },
  ]);
  expect((await employee.query(knowledge.collections)).map(({ _id }) => _id)).toEqual([
    general,
    restricted,
  ]);
  await admin.mutation(knowledge.setGroupMember, { groupId, userId: employeeId, member: false });
  expect((await employee.query(knowledge.collections)).map(({ _id }) => _id)).toEqual([general]);
  await admin.mutation(knowledge.setCollectionPolicy, {
    collectionId: restricted,
    policy: { allStaff: true, groupIds: [] },
  });
  expect((await employee.query(knowledge.collections)).map(({ _id }) => _id)).toEqual([
    general,
    restricted,
  ]);
  await admin.mutation(knowledge.setStaffRole, { userId: employeeId, role: null });
  expect(await employee.query(knowledge.access)).toEqual({ userId: employeeId, role: null });
  expect(await employee.query(knowledge.collections)).toEqual([]);
});

test("restricted access accepts any selected department or a direct grant, but still requires approval", async () => {
  const { t, admin, employee, employeeId } = await setup();
  const first = await admin.mutation(knowledge.createGroup, { name: "Research" });
  const second = await admin.mutation(knowledge.createGroup, { name: "Operations" });
  const policy = { allStaff: false, groupIds: [first, second] };
  const collectionId = await admin.mutation(knowledge.createCollection, {
    name: "Policies",
    policy,
  });
  const direct = { collectionId, userId: employeeId };
  const profile = { userId: employeeId, name: "  Kim Min  ", groupIds: [second] };
  const canRead = () =>
    employee.query(
      async (ctx) => !!(await readableCollection(ctx, await viewer(ctx), collectionId)),
    );
  const visible = async () => (await employee.query(knowledge.collections)).map(({ _id }) => _id);

  await expect(employee.mutation(knowledge.setStaffProfile, profile)).rejects.toThrow(
    /administrator/i,
  );
  await expect(employee.query(knowledge.staffProfile, { userId: employeeId })).rejects.toThrow(
    /administrator/i,
  );
  await expect(employee.query(knowledge.collectionPolicies)).rejects.toThrow(/administrator/i);
  await expect(
    employee.query(knowledge.searchStaff, { text: "", target: { collectionId } }),
  ).rejects.toThrow(/administrator/i);
  expect(await admin.query(knowledge.searchGroups, { text: "oper" })).toEqual([
    { _id: second, name: "Operations" },
  ]);
  await expect(
    admin.mutation(knowledge.setDirectCollectionUser, { ...direct, granted: true }),
  ).rejects.toThrow(/approved staff/i);
  await admin.mutation(knowledge.setStaffProfile, profile);
  expect(await admin.query(knowledge.staffProfile, { userId: employeeId })).toEqual({
    name: "Kim Min",
    groupIds: [second],
  });
  expect(await canRead()).toBe(false);

  await admin.mutation(knowledge.setStaffRole, { userId: employeeId, role: "employee" });
  for (const text of ["Kim", "OTHER-ACCOUNT", employeeId]) {
    expect(await admin.query(knowledge.searchStaff, { text, target: { collectionId } })).toEqual([
      { _id: employeeId, username: "other-account", name: "Kim Min" },
    ]);
  }
  expect(await canRead()).toBe(true);
  expect(await visible()).toEqual([collectionId]);
  await admin.mutation(knowledge.setStaffProfile, { userId: employeeId, groupIds: [first] });
  expect(await canRead()).toBe(true);
  expect(
    (await admin.query(knowledge.groupMembers, { groupId: second, paginationOpts })).page,
  ).toEqual([]);
  expect(
    (await admin.query(knowledge.groupMembers, { groupId: first, paginationOpts })).page,
  ).toEqual([{ _id: employeeId, username: "other-account", name: "Kim Min" }]);
  await admin.mutation(knowledge.setStaffProfile, { ...profile, name: null, groupIds: [] });
  expect(await canRead()).toBe(false);
  expect(await visible()).toEqual([]);

  await expect(
    employee.mutation(knowledge.setDirectCollectionUser, { ...direct, granted: true }),
  ).rejects.toThrow(/administrator/i);
  await expect(
    employee.query(knowledge.directCollectionUsers, { collectionId, paginationOpts }),
  ).rejects.toThrow(/administrator/i);
  await admin.mutation(knowledge.setDirectCollectionUser, { ...direct, granted: true });
  expect(
    await admin.query(knowledge.searchStaff, { text: "other-account", target: { collectionId } }),
  ).toEqual([]);
  expect(await canRead()).toBe(true);
  expect(await visible()).toEqual([collectionId]);
  await admin.mutation(knowledge.setCollectionPolicy, {
    collectionId,
    policy: { allStaff: false, groupIds: [] },
  });
  expect(await canRead()).toBe(true);
  await admin.mutation(knowledge.setStaffRole, { userId: employeeId, role: null });
  expect(await canRead()).toBe(false);
  expect(await visible()).toEqual([]);
  await admin.mutation(knowledge.setDirectCollectionUser, { ...direct, granted: false });
  await admin.mutation(knowledge.setStaffRole, { userId: employeeId, role: "employee" });
  expect(await canRead()).toBe(false);
  expect(await visible()).toEqual([]);
  expect(await t.query(knowledge.collections)).toEqual([]);
});

test("bootstrap is single-use and only a different remaining admin allows demotion", async () => {
  const { t, admin, adminId, employee, employeeId } = await setup();
  await expect(
    t.mutation(internal.knowledgeAccess.bootstrap, { userId: employeeId }),
  ).rejects.toThrow(/already exists/i);
  await expect(
    admin.mutation(knowledge.setStaffRole, { userId: adminId, role: "employee" }),
  ).rejects.toThrow(/last knowledge administrator/i);
  await expect(
    admin.mutation(knowledge.setStaffRole, { userId: adminId, role: null }),
  ).rejects.toThrow(/last knowledge administrator/i);
  await admin.mutation(knowledge.setStaffRole, { userId: employeeId, role: "admin" });
  await admin.mutation(knowledge.setStaffRole, { userId: adminId, role: null });
  expect(await admin.query(knowledge.access)).toEqual({ userId: adminId, role: null });
  expect(await employee.query(knowledge.access)).toEqual({ userId: employeeId, role: "admin" });
  await expect(
    employee.mutation(knowledge.setStaffRole, { userId: employeeId, role: null }),
  ).rejects.toThrow(/last knowledge administrator/i);
  expect(await t.run((ctx) => ctx.db.query("knowledgeAudit").take(10))).toMatchObject([
    { kind: "bootstrap", subjectId: adminId },
    { kind: "staff_changed", actorId: adminId, subjectId: employeeId },
    { kind: "staff_changed", actorId: adminId, subjectId: adminId },
  ]);
  // Simulate an out-of-band role edit; bootstrap must not become available again.
  await t.run((ctx) => ctx.db.patch("users", employeeId, { knowledgeRole: undefined }));
  await expect(t.mutation(internal.knowledgeAccess.bootstrap, { userId: adminId })).rejects.toThrow(
    /already been used/i,
  );
});

test("catalogs enforce their cap and return all 100 authorized collections", async () => {
  const { t, admin } = await setup();
  await t.run(async (ctx) => {
    for (let i = 0; i < 100; i++) {
      await ctx.db.insert("knowledgeGroups", { name: `Group ${i}` });
      await ctx.db.insert("knowledgeCollections", { name: `Collection ${i}` });
    }
  });
  await expect(admin.mutation(knowledge.createGroup, { name: "Over limit" })).rejects.toThrow(
    /at most 100/i,
  );
  await expect(admin.mutation(knowledge.createCollection, { name: "Over limit" })).rejects.toThrow(
    /at most 100/i,
  );
  expect(await admin.query(knowledge.groups)).toHaveLength(100);
  expect(await admin.query(knowledge.collections)).toHaveLength(100);
});

test("historical ready versions require current collection access and publication epoch", async () => {
  const { t, admin, employee, employeeId } = await setup();
  const groupId = await admin.mutation(knowledge.createGroup, { name: "Engineering" });
  const collectionId = await admin.mutation(knowledge.createCollection, {
    name: "Runbooks",
    policy: { allStaff: false, groupIds: [groupId] },
  });
  const { documentId, oldVersionId, currentVersionId } = await t.run(async (ctx) => {
    const newDocumentId = await ctx.db.insert("knowledgeDocuments", {
      collectionId,
      title: "Escalations",
      searchable: true,
      publicationEpoch: 1,
      versionCount: 2,
      updatedAt: 10,
    });
    const storageId = await ctx.storage.store(new Blob(["Escalations"]));
    const version = {
      documentId: newDocumentId,
      filename: "escalations.md",
      format: "markdown",
      publicationEpoch: 1,
      storageId,
      status: "ready",
    } as const;
    const firstVersionId = await ctx.db.insert("knowledgeVersions", { ...version, number: 1 });
    const secondVersionId = await ctx.db.insert("knowledgeVersions", { ...version, number: 2 });
    await ctx.db.patch("knowledgeDocuments", newDocumentId, {
      publishedVersionId: secondVersionId,
      latestVersionId: secondVersionId,
    });
    return {
      documentId: newDocumentId,
      oldVersionId: firstVersionId,
      currentVersionId: secondVersionId,
    };
  });
  const readOldVersion = () =>
    employee.query(async (ctx) => readableVersion(ctx, await viewer(ctx), oldVersionId));
  await admin.mutation(knowledge.setStaffRole, { userId: employeeId, role: "employee" });
  expect(await readOldVersion()).toBeNull();
  await admin.mutation(knowledge.setGroupMember, { groupId, userId: employeeId, member: true });
  expect(await readOldVersion()).toMatchObject({
    version: { _id: oldVersionId },
    document: { _id: documentId },
    collection: { _id: collectionId },
  });
  await t.run((ctx) =>
    ctx.db.patch("knowledgeDocuments", documentId, {
      publishedVersionId: undefined,
      searchable: false,
      publicationEpoch: 2,
    }),
  );
  expect(await readOldVersion()).toBeNull();
  await t.run(async (ctx) => {
    await ctx.db.patch("knowledgeVersions", currentVersionId, { publicationEpoch: 2 });
    await ctx.db.patch("knowledgeDocuments", documentId, {
      publishedVersionId: currentVersionId,
      searchable: true,
    });
  });
  expect(await readOldVersion()).toBeNull();
  expect(
    await employee.query(async (ctx) => readableVersion(ctx, await viewer(ctx), currentVersionId)),
  ).not.toBeNull();
});
