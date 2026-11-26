import { useMutation, usePaginatedQuery } from "convex/react";
import { useId, useState } from "react";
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
import { Empty, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { NativeSelect, NativeSelectOption } from "~/components/ui/native-select";

import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import * as m from "./paraglide/messages.js";
import { fileErrorMessage } from "./user-files";

const pageSize = 20;
type Group = { _id: Id<"knowledgeGroups">; name: string };
type Collection = { _id: Id<"knowledgeCollections">; name: string; groupId?: Group["_id"] };
type Account = { _id: Id<"users">; username: string | null };
type Role = "employee" | "admin" | null;

function accountName({ username, _id }: Account) {
  return username ?? m.cosy_plaid_mule({ id: _id });
}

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
  async function run(operation: () => Promise<void>, failure: string) {
    setError(undefined);
    setPending(true);
    try {
      await operation();
    } catch (cause) {
      setError(fileErrorMessage(cause, failure));
    } finally {
      setPending(false);
    }
  }
  return { pending, error, run, clearError: () => setError(undefined) };
}

function GroupPicker({
  label,
  groups,
  groupId,
  onChange,
  disabled,
}: {
  label: string;
  groups?: Array<Group>;
  groupId: Group["_id"] | null;
  onChange: (groupId: Group["_id"] | null) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <Field data-disabled={disabled || groups === undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <NativeSelect
        id={id}
        value={groupId ?? ""}
        disabled={disabled || groups === undefined}
        onChange={(event) => {
          onChange(groups?.find(({ _id }) => _id === event.currentTarget.value)?._id ?? null);
        }}
      >
        <NativeSelectOption value="">{m.crisp_mango_owl()}</NativeSelectOption>
        {groups?.map(({ _id, name }) => (
          <NativeSelectOption key={_id} value={_id}>
            {name}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </Field>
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
  const [group, setGroup] = useState<Group["_id"] | null>(null);
  const id = useId();

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    void operation.run(async () => {
      const collectionId = await create({ name, groupId: group ?? undefined });
      setName("");
      setGroup(null);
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
              <GroupPicker
                label={m.mellow_lichen_goat()}
                groups={groups}
                groupId={group}
                onChange={setGroup}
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
            <ul className="flex flex-col gap-3">
              {collections.map((collection) => (
                <li key={collection._id} className="border p-3">
                  <CollectionPolicy
                    key={collection.groupId ?? "all"}
                    collection={collection}
                    groups={groups}
                  />
                </li>
              ))}
            </ul>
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
  const setGroup = useMutation(api.knowledgeAccess.setCollectionGroup);
  const operation = useOperation();
  const [groupId, setGroupId] = useState(collection.groupId ?? null);
  const current = collection.groupId
    ? (groups?.find(({ _id }) => _id === collection.groupId)?.name ?? m.swift_acorn_lynx())
    : m.crisp_mango_owl();

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void operation.run(async () => {
          await setGroup({ collectionId: collection._id, groupId });
        }, m.golden_peach_moth());
      }}
    >
      <FieldGroup>
        <h3 className="font-medium break-words">{collection.name}</h3>
        <p className="text-muted-foreground text-sm">
          {m.neat_apricot_coyote({ policy: current })}
        </p>
        <GroupPicker
          label={m.salted_bay_bat({ name: collection.name })}
          groups={groups}
          groupId={groupId}
          onChange={setGroupId}
          disabled={operation.pending}
        />
        <ErrorAlert error={operation.error} />
        <Button
          type="submit"
          size="sm"
          variant="outline"
          className="self-start"
          disabled={operation.pending || groupId === (collection.groupId ?? null)}
        >
          {operation.pending ? m.plush_fern_swan() : m.quiet_maple_skunk()}
        </Button>
      </FieldGroup>
    </form>
  );
}

export function GroupSettings({ groups }: { groups?: Array<Group> }) {
  const create = useMutation(api.knowledgeAccess.createGroup);
  const operation = useOperation();
  const [name, setName] = useState("");
  const [selection, setSelection] = useState<Group["_id"]>();
  const nameId = useId();
  const groupId = useId();
  const group = groups?.find(({ _id }) => _id === selection) ?? groups?.[0];

  return (
    <div className="flex flex-col gap-4">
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
          <CardTitle>{m.happy_ginger_lamb()}</CardTitle>
          <CardDescription>{m.cool_coral_puma()}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {groups === undefined ? (
            <p role="status">{m.fresh_lilac_bison()}</p>
          ) : group ? (
            <>
              <Field>
                <FieldLabel htmlFor={groupId}>{m.sunny_basil_otter()}</FieldLabel>
                <NativeSelect
                  id={groupId}
                  value={group._id}
                  onChange={(event) =>
                    setSelection(groups.find(({ _id }) => _id === event.currentTarget.value)?._id)
                  }
                >
                  {groups.map(({ _id, name: groupName }) => (
                    <NativeSelectOption key={_id} value={_id}>
                      {groupName}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
              <GroupMembership key={group._id} group={group} />
            </>
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>{m.shy_sage_finch()}</EmptyTitle>
              </EmptyHeader>
            </Empty>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function GroupMembership({ group }: { group: Group }) {
  const members = usePaginatedQuery(
    api.knowledgeAccess.groupMembers,
    { groupId: group._id },
    { initialNumItems: pageSize },
  );
  const staff = usePaginatedQuery(api.knowledgeAccess.staff, {}, { initialNumItems: pageSize });
  const change = useMutation(api.knowledgeAccess.setGroupMember);
  const operation = useOperation();
  const [selection, setSelection] = useState<Account["_id"]>();
  const [changed, setChanged] = useState<string>();
  const id = useId();
  const memberIds = new Set(members.results.map(({ _id }) => _id));
  const eligible = staff.results.filter(({ _id, role }) => role !== null && !memberIds.has(_id));
  const selected = eligible.find(({ _id }) => _id === selection);

  function update(account: Account, member: boolean) {
    setChanged(undefined);
    void operation.run(
      async () => {
        await change({ groupId: group._id, userId: account._id, member });
        setChanged(
          member
            ? m.keen_mango_wasp({ account: accountName(account), group: group.name })
            : m.pink_lotus_shrike({ account: accountName(account), group: group.name }),
        );
        if (member) setSelection(undefined);
      },
      member ? m.warm_thyme_elk() : m.pale_reed_wolf(),
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <h3 className="font-medium break-words">{m.pure_mimosa_kiwi({ group: group.name })}</h3>
      {members.status === "LoadingFirstPage" ? (
        <p role="status">{m.wise_poppy_newt()}</p>
      ) : members.results.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{m.round_pine_robin()}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="flex flex-col gap-2">
          {members.results.map((account) => (
            <li
              key={account._id}
              className="flex flex-wrap items-center justify-between gap-2 border p-2"
            >
              <span className="break-all">{accountName(account)}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={operation.pending}
                aria-label={m.zesty_fir_sloth({ account: accountName(account) })}
                onClick={() => update(account, false)}
              >
                {m.fair_clover_deer()}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <More status={members.status} loadMore={members.loadMore} label={m.frosty_peach_viper()} />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (selected) update(selected, true);
        }}
      >
        <FieldGroup>
          <Field data-disabled={operation.pending || eligible.length === 0}>
            <FieldLabel htmlFor={id}>{m.nimble_flax_shark()}</FieldLabel>
            <NativeSelect
              id={id}
              value={selected?._id ?? ""}
              disabled={operation.pending || eligible.length === 0}
              onChange={(event) => {
                setSelection(eligible.find(({ _id }) => _id === event.currentTarget.value)?._id);
              }}
            >
              <NativeSelectOption value="">
                {staff.status === "LoadingFirstPage"
                  ? m.clear_spruce_snail()
                  : eligible.length === 0
                    ? m.blue_hazel_calf()
                    : m.wild_elm_eagle()}
              </NativeSelectOption>
              {eligible.map((account) => (
                <NativeSelectOption key={account._id} value={account._id}>
                  {accountName(account)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <More status={staff.status} loadMore={staff.loadMore} label={m.gentle_jade_alpaca()} />
          <Button type="submit" className="self-start" disabled={operation.pending || !selected}>
            {m.fine_orchid_trout()}
          </Button>
        </FieldGroup>
      </form>
      {changed && (
        <p role="status" className="text-muted-foreground text-sm">
          {changed}
        </p>
      )}
      <ErrorAlert error={operation.error} />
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

export function StaffSettings({ userId }: { userId: Account["_id"] }) {
  const staff = usePaginatedQuery(api.knowledgeAccess.staff, {}, { initialNumItems: pageSize });
  const setRole = useMutation(api.knowledgeAccess.setStaffRole);
  const operation = useOperation();
  const [confirmation, setConfirmation] = useState<{ account: Account; role: Role }>();

  function choose(account: Account, role: Role) {
    operation.clearError();
    setConfirmation({ account, role });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{m.proud_bamboo_bear()}</CardTitle>
        <CardDescription>{m.breezy_pine_pelican()}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {staff.status === "LoadingFirstPage" ? (
          <p role="status">{m.clear_spruce_snail()}</p>
        ) : staff.results.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{m.bold_alder_lion()}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="flex flex-col gap-3">
            {staff.results.map((account) => (
              <li key={account._id} className="flex flex-col gap-2 border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-medium break-all">
                    {account._id === userId
                      ? m.dull_ginger_sparrow({ account: accountName(account) })
                      : accountName(account)}
                  </h3>
                  <Badge variant={account.role === null ? "outline" : "secondary"}>
                    {roleName(account.role)}
                  </Badge>
                </div>
                <div className="flex flex-wrap gap-2">
                  {account.role !== "employee" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={operation.pending}
                      onClick={() => choose(account, "employee")}
                      aria-label={
                        account.role === "admin"
                          ? m.ripe_hazelnut_ape({ account: accountName(account) })
                          : m.brave_fig_walrus({ account: accountName(account) })
                      }
                    >
                      {account.role === "admin" ? m.airy_lemon_frog() : m.rare_anise_cobra()}
                    </Button>
                  )}
                  {account.role !== "admin" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={operation.pending}
                      onClick={() => choose(account, "admin")}
                      aria-label={m.crafty_clove_ant({ account: accountName(account) })}
                    >
                      {m.amber_berry_camel()}
                    </Button>
                  )}
                  {account.role !== null && (
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={operation.pending}
                      onClick={() => choose(account, null)}
                      aria-label={m.sandy_coconut_snipe({ account: accountName(account) })}
                    >
                      {m.perky_myrtle_raven()}
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        <More status={staff.status} loadMore={staff.loadMore} label={m.gentle_jade_alpaca()} />
      </CardContent>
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
