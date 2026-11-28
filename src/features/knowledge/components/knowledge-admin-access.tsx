import { createColumnHelper } from "@tanstack/react-table";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { Ellipsis } from "lucide-react";
import { useCallback, useId, useMemo, useState } from "react";
import type { SubmitEvent } from "react";

import { Alert, AlertDescription } from "~/components/ui/alert";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Checkbox } from "~/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { Empty, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";

import { api } from "../../../../convex/_generated/api.js";
import type { Id } from "../../../../convex/_generated/dataModel.js";
import * as m from "../../../paraglide/messages.js";
import { fileErrorMessage } from "../../files/components/user-files.js";
import {
  AccountPicker,
  DepartmentOptions,
  accountLabel,
  accountName,
} from "./knowledge-access-pickers.js";
import type { Account, Group } from "./knowledge-access-pickers.js";
import { ManagementTable } from "./knowledge-management-table.js";
import type { managementTableFeatures } from "./knowledge-management-table.js";

const pageSize = 20;
type Policy = { allStaff: boolean; groupIds: Array<Group["_id"]> };
type Collection = { _id: Id<"knowledgeCollections">; name: string; policy: Policy };
const openPolicy: Policy = { allStaff: true, groupIds: [] };
const noGroups: Array<Group["_id"]> = [];
type Role = "employee" | "admin" | null;
type StaffAccount = Account & { role: Role };

const groupColumns = createColumnHelper<typeof managementTableFeatures, Group>();
const memberColumns = createColumnHelper<typeof managementTableFeatures, Account>();
const staffColumns = createColumnHelper<typeof managementTableFeatures, StaffAccount>();

function ErrorAlert({ error }: { error?: string }) {
  return error ? (
    <Alert variant="destructive">
      <AlertDescription>{error}</AlertDescription>
    </Alert>
  ) : null;
}

function useOperation() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const clearError = useCallback(() => setError(undefined), []);
  const run = useCallback(async (operation: () => Promise<void>, failure: string) => {
    setError(undefined);
    setPending(true);
    try {
      await operation();
    } catch (cause) {
      setError(fileErrorMessage(cause, failure));
    } finally {
      setPending(false);
    }
  }, []);
  return { pending, error, run, clearError };
}

function PolicyFields({
  policy,
  groups,
  onChange,
  disabled,
}: {
  policy: Policy;
  groups?: Array<Group>;
  onChange: (policy: Policy) => void;
  disabled: boolean;
}) {
  const id = useId();
  return (
    <>
      <Field orientation="horizontal" data-disabled={disabled}>
        <Checkbox
          id={id}
          checked={policy.allStaff}
          disabled={disabled}
          onCheckedChange={(allStaff) => onChange({ ...policy, allStaff })}
        />
        <FieldLabel htmlFor={id}>{m.crisp_mango_owl()}</FieldLabel>
      </Field>
      {!policy.allStaff && groups && (
        <DepartmentOptions
          groups={groups}
          selected={policy.groupIds}
          disabled={disabled}
          onChange={(groupIds) => onChange({ ...policy, groupIds })}
        />
      )}
    </>
  );
}

export function CollectionSettings({
  collections,
  groups,
  onCreated,
}: {
  collections?: Array<Collection>;
  groups?: Array<Group>;
  onCreated: (collectionId: Collection["_id"]) => void;
}) {
  const create = useMutation(api.knowledgeAccess.createCollection);
  const operation = useOperation();
  const [name, setName] = useState("");
  const [policy, setPolicy] = useState(openPolicy);
  const [selection, setSelection] = useState<Collection["_id"]>();
  const collection = collections?.find(({ _id }) => _id === selection) ?? collections?.[0];
  const collectionLabel = useId();
  const id = useId();

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    void operation.run(async () => {
      const collectionId = await create({ name, policy });
      setName("");
      setPolicy(openPolicy);
      setSelection(collectionId);
      onCreated(collectionId);
    }, m.silky_pebble_fox());
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>{m.fuzzy_piano_seal()}</CardTitle>
          <CardDescription>{m.dapper_saffron_ibis()}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit}>
            <FieldGroup>
              <Field data-disabled={operation.pending}>
                <FieldLabel htmlFor={id}>{m.brisk_iris_whale()}</FieldLabel>
                <Input
                  id={id}
                  required
                  maxLength={120}
                  value={name}
                  disabled={operation.pending}
                  onChange={(event) => setName(event.currentTarget.value)}
                />
              </Field>
              <PolicyFields
                groups={groups}
                policy={policy}
                onChange={setPolicy}
                disabled={operation.pending}
              />
              <ErrorAlert error={operation.error} />
              <Button
                type="submit"
                className="self-start"
                disabled={!name.trim() || operation.pending || groups === undefined}
              >
                {operation.pending ? m.tiny_mint_badger() : m.calm_lotus_panda()}
              </Button>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{m.rosy_cedar_hare()}</CardTitle>
          <CardDescription>{m.gentle_birch_dove()}</CardDescription>
        </CardHeader>
        <CardContent>
          {collections === undefined ? (
            <p role="status">{m.jolly_tulip_yak()}</p>
          ) : collections.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>{m.bright_melon_crane()}</EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="flex flex-col gap-4">
              <Field>
                <FieldLabel htmlFor={collectionLabel}>{m.bright_bamboo_parrot()}</FieldLabel>
                <Select
                  value={collection?._id ?? null}
                  onValueChange={(collectionId) => setSelection(collectionId ?? undefined)}
                >
                  <SelectTrigger id={collectionLabel} className="w-full">
                    <SelectValue>{collection?.name}</SelectValue>
                  </SelectTrigger>
                  <SelectContent alignItemWithTrigger={false}>
                    <SelectGroup>
                      {collections.map(({ _id, name: collectionName }) => (
                        <SelectItem key={_id} value={_id}>
                          {collectionName}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              {collection && (
                <>
                  <CollectionPolicy
                    key={`policy:${collection._id}`}
                    collection={collection}
                    groups={groups}
                  />
                  <DirectCollectionUsers key={collection._id} collection={collection} />
                </>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function CollectionPolicy({
  collection,
  groups,
}: {
  collection: Collection;
  groups?: Array<Group>;
}) {
  const save = useMutation(api.knowledgeAccess.setCollectionPolicy);
  const operation = useOperation();
  const [draft, setDraft] = useState<Policy>();
  const policy = draft ?? collection.policy;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void operation.run(async () => {
          await save({ collectionId: collection._id, policy });
          setDraft(undefined);
        }, m.golden_peach_moth());
      }}
    >
      <FieldGroup>
        <PolicyFields
          groups={groups}
          policy={policy}
          onChange={setDraft}
          disabled={operation.pending}
        />
        <ErrorAlert error={operation.error} />
        <Button
          type="submit"
          size="sm"
          variant="outline"
          className="self-start"
          disabled={operation.pending || !draft || groups === undefined}
        >
          {operation.pending ? m.plush_fern_swan() : m.quiet_maple_skunk()}
        </Button>
      </FieldGroup>
    </form>
  );
}

function DirectCollectionUsers({ collection }: { collection: Collection }) {
  const args = { collectionId: collection._id };
  const direct = usePaginatedQuery(api.knowledgeAccess.directCollectionUsers, args, {
    initialNumItems: pageSize,
  });
  const update = useMutation(api.knowledgeAccess.setDirectCollectionUser);
  const operation = useOperation();
  const [selected, setSelection] = useState<Account | null>(null);

  function change(userId: Account["_id"], granted: boolean) {
    void operation.run(async () => {
      await update({ ...args, userId, granted });
      if (granted) setSelection(null);
    }, m.copper_poppy_finch());
  }

  return (
    <section className="flex flex-col gap-3 border-t pt-4">
      <h3 className="font-medium">{m.mint_plum_heron()}</h3>
      <p className="text-muted-foreground">{m.indigo_wheat_otter()}</p>
      {direct.status === "LoadingFirstPage" ? (
        <p role="status">{m.clear_spruce_snail()}</p>
      ) : direct.results.length ? (
        <ul className="flex flex-col gap-2">
          {direct.results.map((account) => (
            <li key={account._id} className="flex flex-wrap items-center justify-between gap-2">
              <span className="break-all">{accountLabel(account)}</span>
              <Button
                type="button"
                size="sm"
                aria-label={m.maple_dusk_cod({ account: accountLabel(account) })}
                variant="outline"
                disabled={operation.pending}
                onClick={() => change(account._id, false)}
              >
                {m.olive_teal_frog()}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p>{m.pale_cedar_moth()}</p>
      )}
      <More status={direct.status} loadMore={direct.loadMore} label={m.gentle_jade_alpaca()} />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (selected && !operation.pending) change(selected._id, true);
        }}
      >
        <FieldGroup>
          <AccountPicker
            target={args}
            value={selected}
            onChange={setSelection}
            disabled={operation.pending}
          />
          <ErrorAlert error={operation.error} />
          <Button type="submit" className="self-start" disabled={!selected || operation.pending}>
            {m.golden_birch_lark()}
          </Button>
        </FieldGroup>
      </form>
    </section>
  );
}

export function GroupSettings({ groups }: { groups?: Array<Group> }) {
  const create = useMutation(api.knowledgeAccess.createGroup);
  const operation = useOperation();
  const [name, setName] = useState("");
  const [selection, setSelection] = useState<Group["_id"]>();
  const nameId = useId();
  const membersId = useId();
  const group = groups?.find(({ _id }) => _id === selection) ?? groups?.[0];
  const selectedGroupId = group?._id;
  const columns = useMemo(
    () =>
      groupColumns.columns([
        groupColumns.accessor("name", {
          header: () => m.soft_lime_wren(),
          cell: ({ getValue }) => <span className="font-medium">{getValue()}</span>,
        }),
        groupColumns.display({
          id: "actions",
          header: () => m.soft_crimson_lark(),
          cell: ({ row }) => {
            const { _id, name: groupName } = row.original;
            const selected = _id === selectedGroupId;
            return (
              <Button
                type="button"
                variant={selected ? "secondary" : "outline"}
                size="sm"
                aria-pressed={selected}
                aria-controls={membersId}
                aria-label={m.tall_olive_moth({ name: groupName })}
                onClick={() => setSelection(_id)}
              >
                {m.sunny_basil_otter()}
              </Button>
            );
          },
        }),
      ]),
    [membersId, selectedGroupId],
  );

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="flex min-w-0 flex-col gap-4">
        <Card>
          <CardHeader>
            <CardTitle>{m.lucid_daisy_horse()}</CardTitle>
            <CardDescription>{m.ivory_plum_tern()}</CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void operation.run(async () => {
                  setSelection(await create({ name }));
                  setName("");
                }, m.misty_oak_beetle());
              }}
            >
              <FieldGroup>
                <Field data-disabled={operation.pending}>
                  <FieldLabel htmlFor={nameId}>{m.soft_lime_wren()}</FieldLabel>
                  <Input
                    id={nameId}
                    required
                    maxLength={120}
                    disabled={operation.pending}
                    value={name}
                    onChange={(event) => setName(event.currentTarget.value)}
                  />
                </Field>
                <ErrorAlert error={operation.error} />
                <Button
                  type="submit"
                  className="self-start"
                  disabled={!name.trim() || operation.pending}
                >
                  {operation.pending ? m.tiny_mint_badger() : m.vivid_rose_crow()}
                </Button>
              </FieldGroup>
            </form>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{m.linen_cobalt_heron()}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {groups === undefined ? (
              <p role="status">{m.fresh_lilac_bison()}</p>
            ) : (
              <ManagementTable
                rows={groups}
                columns={columns}
                label={m.linen_cobalt_heron()}
                empty={m.shy_sage_finch()}
                searchLabel={m.rose_amber_otter()}
              />
            )}
          </CardContent>
        </Card>
      </div>
      {group && (
        <Card id={membersId} className="min-w-0">
          <CardHeader>
            <CardTitle className="wrap-break-word">
              {m.pure_mimosa_kiwi({ group: group.name })}
            </CardTitle>
            <CardDescription>{m.cool_coral_puma()}</CardDescription>
          </CardHeader>
          <CardContent>
            <GroupMembership key={group._id} group={group} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function GroupMembership({ group }: { group: Group }) {
  const members = usePaginatedQuery(
    api.knowledgeAccess.groupMembers,
    { groupId: group._id },
    { initialNumItems: pageSize },
  );
  const change = useMutation(api.knowledgeAccess.setGroupMember);
  const { pending, error, run } = useOperation();
  const [selected, setSelection] = useState<Account | null>(null);
  const [changed, setChanged] = useState<string>();

  const update = useCallback(
    (account: Account, member: boolean) => {
      setChanged(undefined);
      void run(
        async () => {
          await change({ groupId: group._id, userId: account._id, member });
          setChanged(
            member
              ? m.keen_mango_wasp({ account: accountName(account), group: group.name })
              : m.pink_lotus_shrike({ account: accountName(account), group: group.name }),
          );
          if (member) setSelection(null);
        },
        member ? m.warm_thyme_elk() : m.pale_reed_wolf(),
      );
    },
    [change, group._id, group.name, run],
  );
  const columns = useMemo(
    () =>
      memberColumns.columns([
        memberColumns.accessor(accountLabel, {
          id: "username",
          header: () => m.fir_honey_koala(),
        }),
        memberColumns.display({
          id: "actions",
          header: () => m.soft_crimson_lark(),
          cell: ({ row }) => (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pending}
              aria-label={m.zesty_fir_sloth({ account: accountName(row.original) })}
              onClick={() => update(row.original, false)}
            >
              {m.fair_clover_deer()}
            </Button>
          ),
        }),
      ]),
    [pending, update],
  );

  return (
    <div className="flex flex-col gap-3">
      {members.status === "LoadingFirstPage" ? (
        <p role="status">{m.wise_poppy_newt()}</p>
      ) : (
        <ManagementTable
          rows={members.results}
          columns={columns}
          label={m.pure_mimosa_kiwi({ group: group.name })}
          empty={m.round_pine_robin()}
        />
      )}
      <More status={members.status} loadMore={members.loadMore} label={m.frosty_peach_viper()} />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (selected) update(selected, true);
        }}
      >
        <FieldGroup>
          <AccountPicker
            target={{ groupId: group._id }}
            value={selected}
            onChange={setSelection}
            disabled={pending}
          />
          <Button type="submit" className="self-start" disabled={pending || !selected}>
            {m.fine_orchid_trout()}
          </Button>
        </FieldGroup>
      </form>
      {changed && (
        <p role="status" className="text-sm text-muted-foreground">
          {changed}
        </p>
      )}
      <ErrorAlert error={error} />
    </div>
  );
}

function More({
  status,
  loadMore,
  label,
}: {
  status: string;
  loadMore: (count: number) => void;
  label: string;
}) {
  if (status !== "CanLoadMore" && status !== "LoadingMore") return null;
  return (
    <Button
      type="button"
      variant="outline"
      className="self-start"
      disabled={status === "LoadingMore"}
      onClick={() => loadMore(pageSize)}
    >
      {status === "LoadingMore" ? m.sweet_avocado_lark() : label}
    </Button>
  );
}

const roleName = (role: Role) =>
  role === "admin"
    ? m.silver_rice_gecko()
    : role === "employee"
      ? m.yellow_wheat_pony()
      : m.little_moss_mouse();

function StaffActions({
  account,
  pending,
  choose,
  editProfile,
}: {
  account: StaffAccount;
  pending: boolean;
  choose: (account: Account, role: Role) => void;
  editProfile: (account: Account) => void;
}) {
  const name = accountName(account);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button type="button" variant="outline" size="icon-sm" />}
        disabled={pending}
        aria-label={m.pear_dusk_heron({ account: name })}
      >
        <Ellipsis aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={() => editProfile(account)}>
            {m.coral_iris_panda()}
          </DropdownMenuItem>
          {account.role !== "employee" && (
            <DropdownMenuItem
              onClick={() => choose(account, "employee")}
              aria-label={
                account.role === "admin"
                  ? m.ripe_hazelnut_ape({ account: name })
                  : m.brave_fig_walrus({ account: name })
              }
            >
              {account.role === "admin" ? m.airy_lemon_frog() : m.rare_anise_cobra()}
            </DropdownMenuItem>
          )}
          {account.role !== "admin" && (
            <DropdownMenuItem
              onClick={() => choose(account, "admin")}
              aria-label={m.crafty_clove_ant({ account: name })}
            >
              {m.amber_berry_camel()}
            </DropdownMenuItem>
          )}
          {account.role !== null && (
            <DropdownMenuItem
              variant="destructive"
              onClick={() => choose(account, null)}
              aria-label={m.sandy_coconut_snipe({ account: name })}
            >
              {m.perky_myrtle_raven()}
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function StaffProfileDialog({
  account,
  groups,
  onClose,
}: {
  account: Account;
  groups?: Array<Group>;
  onClose: () => void;
}) {
  const profile = useQuery(api.knowledgeAccess.staffProfile, { userId: account._id });
  const save = useMutation(api.knowledgeAccess.setStaffProfile);
  const operation = useOperation();
  const [draftName, setDraftName] = useState<string>();
  const [draftGroups, setDraftGroups] = useState<Array<Group["_id"]>>();
  const name = draftName ?? profile?.name ?? "";
  const groupIds = draftGroups ?? profile?.groupIds ?? noGroups;
  const id = useId();

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !operation.pending) onClose();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-auto">
        <DialogHeader>
          <DialogTitle>{m.coral_iris_panda()}</DialogTitle>
          <DialogDescription>{accountLabel(account)}</DialogDescription>
        </DialogHeader>
        {profile === undefined || groups === undefined ? (
          <p role="status">{m.clear_spruce_snail()}</p>
        ) : !profile ? (
          <p>{m.bold_alder_lion()}</p>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (operation.pending) return;
              void operation.run(async () => {
                await save({
                  userId: account._id,
                  name: draftName === undefined ? undefined : draftName.trim() || null,
                  groupIds: draftGroups,
                });
                onClose();
              }, m.soft_raven_apricot());
            }}
          >
            <FieldGroup>
              <Field data-disabled={operation.pending}>
                <FieldLabel htmlFor={id}>{m.silver_maple_boar()}</FieldLabel>
                <Input
                  id={id}
                  value={name}
                  maxLength={120}
                  disabled={operation.pending}
                  onChange={(event) => setDraftName(event.currentTarget.value)}
                />
              </Field>
              <DepartmentOptions
                groups={groups}
                selected={groupIds}
                disabled={operation.pending}
                onChange={setDraftGroups}
              />
              <ErrorAlert error={operation.error} />
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={operation.pending}
                  onClick={onClose}
                >
                  {m.lean_cacao_squid()}
                </Button>
                <Button
                  type="submit"
                  disabled={
                    operation.pending || (draftName === undefined && draftGroups === undefined)
                  }
                >
                  {operation.pending ? m.plush_fern_swan() : m.hazy_lime_badger()}
                </Button>
              </DialogFooter>
            </FieldGroup>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function StaffSettings({
  userId,
  groups,
}: {
  userId: Account["_id"];
  groups?: Array<Group>;
}) {
  const staff = usePaginatedQuery(api.knowledgeAccess.staff, {}, { initialNumItems: pageSize });
  const setRole = useMutation(api.knowledgeAccess.setStaffRole);
  const operation = useOperation();
  const { clearError, pending } = operation;
  const [confirmation, setConfirmation] = useState<{ account: Account; role: Role }>();
  const [editing, setEditing] = useState<Account>();

  const choose = useCallback(
    (account: Account, role: Role) => {
      clearError();
      setConfirmation({ account, role });
    },
    [clearError],
  );
  const columns = useMemo(
    () =>
      staffColumns.columns([
        staffColumns.accessor(
          ({ name, username, _id }) => `${name ?? ""} ${username ?? ""} ${_id}`.trim(),
          {
            id: "account",
            header: () => m.account(),
            cell: ({ row }) => {
              const account = row.original;
              const name = accountLabel(account);
              return (
                <div className="flex flex-col gap-1 break-all">
                  <span className="font-medium">
                    {account._id === userId ? m.dull_ginger_sparrow({ account: name }) : name}
                  </span>
                  {account.username && <code className="text-muted-foreground">{account._id}</code>}
                </div>
              );
            },
          },
        ),
        staffColumns.accessor((account) => roleName(account.role), {
          id: "role",
          header: () => m.silver_birch_kite(),
          cell: ({ getValue, row }) => (
            <Badge variant={row.original.role === null ? "outline" : "secondary"}>
              {getValue()}
            </Badge>
          ),
        }),
        staffColumns.display({
          id: "actions",
          header: () => m.soft_crimson_lark(),
          cell: ({ row }) => (
            <StaffActions
              account={row.original}
              pending={pending}
              choose={choose}
              editProfile={setEditing}
            />
          ),
        }),
      ]),
    [choose, pending, userId],
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>{m.proud_bamboo_bear()}</CardTitle>
        <CardDescription>{m.breezy_pine_pelican()}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {staff.status === "LoadingFirstPage" ? (
          <p role="status">{m.clear_spruce_snail()}</p>
        ) : (
          <ManagementTable
            rows={staff.results}
            columns={columns}
            label={m.proud_bamboo_bear()}
            empty={m.bold_alder_lion()}
            searchLabel={m.ash_mint_stork()}
            searchHelp={staff.status === "Exhausted" ? undefined : m.pearl_iris_lamb()}
          />
        )}
        <More status={staff.status} loadMore={staff.loadMore} label={m.gentle_jade_alpaca()} />
      </CardContent>
      {editing && (
        <StaffProfileDialog
          account={editing}
          groups={groups}
          onClose={() => setEditing(undefined)}
        />
      )}
      <AlertDialog
        open={!!confirmation}
        onOpenChange={(open) => {
          if (!open && !operation.pending) setConfirmation(undefined);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{m.still_aloe_zebra()}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmation && (
                <>
                  {m.drowsy_pepper_bobcat({
                    account: accountName(confirmation.account),
                    role: roleName(confirmation.role),
                  })}{" "}
                  {confirmation.role === "admin"
                    ? m.clean_papaya_tiger()
                    : confirmation.role === "employee"
                      ? m.light_banana_heron()
                      : m.dark_holly_moose()}
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ErrorAlert error={operation.error} />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={operation.pending}>
              {m.lean_cacao_squid()}
            </AlertDialogCancel>
            <Button
              type="button"
              disabled={operation.pending}
              variant={confirmation?.role === null ? "destructive" : "default"}
              onClick={() => {
                if (!confirmation) return;
                void operation.run(async () => {
                  await setRole({ userId: confirmation.account._id, role: confirmation.role });
                  setConfirmation(undefined);
                }, m.tidy_fennel_duck());
              }}
            >
              {operation.pending ? m.plush_fern_swan() : m.rapid_violet_crab()}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
