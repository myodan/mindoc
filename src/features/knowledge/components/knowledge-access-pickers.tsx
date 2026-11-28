import { useQuery } from "convex/react";
import { useDeferredValue, useId, useState } from "react";

import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  useComboboxAnchor,
} from "~/components/ui/combobox";
import { Field, FieldLabel } from "~/components/ui/field";

import { api } from "../../../../convex/_generated/api.js";
import type { Id } from "../../../../convex/_generated/dataModel.js";
import * as m from "../../../paraglide/messages.js";

export type Group = { _id: Id<"knowledgeGroups">; name: string };
export type Account = { _id: Id<"users">; username: string | null; name: string | null };
type AccountTarget =
  | { collectionId: Id<"knowledgeCollections"> }
  | { groupId: Id<"knowledgeGroups"> };
const noAccounts: Array<Account> = [];
const noDepartments: Array<Group> = [];
const sameAccount = (item: Account, value: Account) => item._id === value._id;
const sameGroup = (item: Group, value: Group) => item._id === value._id;
const groupName = (group: Group) => group.name;

export function accountName({ username, _id }: Account) {
  return username ?? m.cosy_plaid_mule({ id: _id });
}

export function accountLabel(account: Account) {
  return account.name
    ? m.ivory_fern_stork({ name: account.name, username: accountName(account) })
    : accountName(account);
}

export function DepartmentOptions({
  groups,
  selected,
  onChange,
  disabled,
}: {
  groups: Array<Group>;
  selected: Array<Group["_id"]>;
  onChange: (ids: Array<Group["_id"]>) => void;
  disabled: boolean;
}) {
  const id = useId();
  const anchor = useComboboxAnchor();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const term = input.trim();
  const deferred = useDeferredValue(term);
  const results = useQuery(api.knowledgeAccess.searchGroups, open ? { text: deferred } : "skip");
  const items = term === deferred ? results : undefined;
  const value = selected.map(
    (groupId) => groups.find(({ _id }) => _id === groupId) ?? { _id: groupId, name: groupId },
  );

  return (
    <Field data-disabled={disabled}>
      <FieldLabel htmlFor={id}>{m.cedar_indigo_wren()}</FieldLabel>
      <Combobox
        multiple
        value={value}
        items={items ?? noDepartments}
        filter={null}
        disabled={disabled}
        itemToStringLabel={groupName}
        isItemEqualToValue={sameGroup}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setInput("");
        }}
        onInputValueChange={(next) => setInput(next)}
        onValueChange={(next) => onChange(next.map(({ _id }) => _id))}
      >
        <ComboboxChips ref={anchor}>
          {value.map((group) => (
            <ComboboxChip key={group._id}>{group.name}</ComboboxChip>
          ))}
          <ComboboxChipsInput id={id} maxLength={120} placeholder={m.rose_amber_otter()} />
        </ComboboxChips>
        <ComboboxContent anchor={anchor}>
          <ComboboxEmpty>{items ? m.frosty_sienna_finch() : m.sweet_avocado_lark()}</ComboboxEmpty>
          <ComboboxList>
            {(group: Group) => (
              <ComboboxItem key={group._id} value={group}>
                {group.name}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </Field>
  );
}

export function AccountPicker({
  target,
  value,
  onChange,
  disabled,
}: {
  target: AccountTarget;
  value: Account | null;
  onChange: (account: Account | null) => void;
  disabled: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const term = input.trim();
  const deferred = useDeferredValue(term);
  const results = useQuery(
    api.knowledgeAccess.searchStaff,
    open ? { target, text: deferred } : "skip",
  );
  const items = term === deferred ? results : undefined;

  return (
    <Field data-disabled={disabled}>
      <FieldLabel htmlFor={id}>{m.nimble_flax_shark()}</FieldLabel>
      <Combobox
        value={value}
        items={items ?? noAccounts}
        filter={null}
        disabled={disabled}
        itemToStringLabel={accountLabel}
        isItemEqualToValue={sameAccount}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setInput("");
        }}
        onInputValueChange={(next, { reason }) => {
          if (reason === "input-change" || !next) setInput(next);
        }}
        onValueChange={(next) => {
          setInput("");
          onChange(next);
        }}
      >
        <ComboboxInput
          id={id}
          maxLength={120}
          placeholder={m.rose_sage_wren()}
          disabled={disabled}
        />
        <ComboboxContent>
          <ComboboxEmpty>{items ? m.frosty_sienna_finch() : m.sweet_avocado_lark()}</ComboboxEmpty>
          <ComboboxList>
            {(account: Account) => (
              <ComboboxItem key={account._id} value={account}>
                {accountLabel(account)}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </Field>
  );
}
