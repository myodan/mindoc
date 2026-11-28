import { createComponentImplementation } from "@a2ui/react";
import type { ReactCatalogComponent } from "@a2ui/react";
import {
  ButtonApi,
  CardApi,
  CheckBoxApi,
  ChoicePickerApi,
  DateTimeInputApi,
  DividerApi,
  ModalApi,
  SliderApi,
  TabsApi,
  TextFieldApi,
} from "@a2ui/web_core/catalogs/basic/v1";
import { useId, useState } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";

import { Button } from "~/components/ui/button";
import { Card, CardContent } from "~/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "~/components/ui/chart";
import { Checkbox } from "~/components/ui/checkbox";
import { Dialog, DialogContent, DialogTitle } from "~/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";
import { Separator } from "~/components/ui/separator";
import { Slider } from "~/components/ui/slider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { Textarea } from "~/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import * as m from "~/paraglide/messages.js";

import { chartApi, chatCatalog } from "../lib/chat-a2ui-catalog.js";

function Errors({
  messages,
  errorRef,
}: {
  messages?: Array<string>;
  errorRef?: (element: Element | null) => void;
}) {
  return <FieldError ref={errorRef} errors={messages?.map((message) => ({ message }))} />;
}

const replacements: Record<string, ReactCatalogComponent> = {
  Button: createComponentImplementation(
    ButtonApi,
    ({ props, buildChild, accessibilityRef, validationErrorsRef }) => (
      <>
        <Button
          type="button"
          ref={accessibilityRef}
          disabled={props.isValid === false}
          variant={
            props.variant === "primary"
              ? "default"
              : props.variant === "borderless"
                ? "ghost"
                : "outline"
          }
          onClick={() => void props.action()}
        >
          {props.child && buildChild(props.child)}
        </Button>
        <Errors messages={props.validationErrors} errorRef={validationErrorsRef} />
      </>
    ),
  ),
  Chart: createComponentImplementation(chartApi, ({ props, accessibilityRef }) => {
    const { data, kind, seriesLabel, title } = props;
    const config = {
      value: { label: seriesLabel, theme: { light: "var(--chart-3)", dark: "var(--chart-1)" } },
    };
    const axes = (
      <>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} tickMargin={8} />
        <YAxis tickLine={false} width="auto" />
        <ChartTooltip content={<ChartTooltipContent />} />
      </>
    );
    return (
      <figure ref={accessibilityRef} className="w-full min-w-0">
        <figcaption className="text-sm font-medium">{title}</figcaption>
        <p className="text-xs text-muted-foreground">{seriesLabel}</p>
        <ChartContainer className="h-64 w-full" config={config}>
          {kind === "line" ? (
            <LineChart data={data}>
              {axes}
              <Line
                dataKey="value"
                isAnimationActive={false}
                stroke="var(--color-value)"
                strokeWidth={2}
              />
            </LineChart>
          ) : (
            <BarChart data={data}>
              {axes}
              <Bar dataKey="value" fill="var(--color-value)" isAnimationActive={false} />
            </BarChart>
          )}
        </ChartContainer>
      </figure>
    );
  }),
  Card: createComponentImplementation(CardApi, ({ props, buildChild }) => (
    <Card>
      <CardContent>{props.child && buildChild(props.child)}</CardContent>
    </Card>
  )),
  Divider: createComponentImplementation(DividerApi, ({ props }) => (
    <Separator orientation={props.axis} />
  )),
  TextField: createComponentImplementation(
    TextFieldApi,
    function TextField({ props, accessibilityRef, validationErrorsRef }) {
      const id = useId();
      const invalid = props.isValid === false;
      const control = {
        id,
        ref: accessibilityRef,
        "aria-invalid": invalid || undefined,
        value: props.value ?? "",
        placeholder: props.placeholder,
        onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
          props.setValue(event.target.value),
      };
      return (
        <Field data-invalid={invalid || undefined}>
          {props.label && <FieldLabel htmlFor={id}>{props.label}</FieldLabel>}
          {props.variant === "longText" ? (
            <Textarea {...control} />
          ) : (
            <Input
              {...control}
              type={
                props.variant === "number"
                  ? "number"
                  : props.variant === "obscured"
                    ? "password"
                    : "text"
              }
            />
          )}
          <Errors messages={props.validationErrors} errorRef={validationErrorsRef} />
        </Field>
      );
    },
  ),
  CheckBox: createComponentImplementation(
    CheckBoxApi,
    ({ props, accessibilityRef, validationErrorsRef }) => (
      <Field data-invalid={props.isValid === false || undefined}>
        <FieldLabel>
          <Checkbox
            ref={accessibilityRef}
            checked={props.value ?? false}
            onCheckedChange={(checked) => props.setValue(checked)}
          />
          {props.label}
        </FieldLabel>
        <Errors messages={props.validationErrors} errorRef={validationErrorsRef} />
      </Field>
    ),
  ),
  ChoicePicker: createComponentImplementation(
    ChoicePickerApi,
    function ChoicePicker({ props, accessibilityRef, validationErrorsRef }) {
      const labelId = useId();
      const [filter, setFilter] = useState("");
      const selected: Array<string> = props.value ?? [];
      const multiple = props.variant === "multipleSelection";
      const options = props.options.filter(
        ({ label }) =>
          !props.filterable || (label ?? "").toLowerCase().includes(filter.toLowerCase()),
      );
      const group = { ref: accessibilityRef, "aria-labelledby": props.label ? labelId : undefined };
      return (
        <Field data-invalid={props.isValid === false || undefined}>
          {props.label && <FieldLabel id={labelId}>{props.label}</FieldLabel>}
          {props.filterable && (
            <Input
              aria-label={m.maple_crane_filter()}
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            />
          )}
          {props.displayStyle === "chips" ? (
            <ToggleGroup
              {...group}
              className="flex-wrap"
              variant="outline"
              multiple={multiple}
              value={selected}
              onValueChange={(values) => {
                if (multiple || values.length) props.setValue(values);
              }}
            >
              {options.map(({ label, value }) => (
                <ToggleGroupItem key={value} value={value}>
                  {label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          ) : multiple ? (
            <Field {...group}>
              {options.map(({ label, value }) => (
                <FieldLabel key={value}>
                  <Checkbox
                    checked={selected.includes(value)}
                    onCheckedChange={(checked) =>
                      props.setValue(
                        checked
                          ? [...selected, value]
                          : selected.filter((entry) => entry !== value),
                      )
                    }
                  />
                  {label}
                </FieldLabel>
              ))}
            </Field>
          ) : (
            <RadioGroup
              {...group}
              value={selected[0] ?? null}
              onValueChange={(value) => props.setValue([value])}
            >
              {options.map(({ label, value }) => (
                <FieldLabel key={value}>
                  <RadioGroupItem value={value} />
                  {label}
                </FieldLabel>
              ))}
            </RadioGroup>
          )}
          <Errors messages={props.validationErrors} errorRef={validationErrorsRef} />
        </Field>
      );
    },
  ),
  Slider: createComponentImplementation(
    SliderApi,
    function Range({ props, accessibilityRef, validationErrorsRef }) {
      const min = props.min ?? 0;
      const max = props.max;
      const value = Math.min(Math.max(props.value ?? 0, min), Math.max(min, max));
      return (
        <Field data-invalid={props.isValid === false || undefined}>
          <div className="flex justify-between gap-2">
            <span>{props.label}</span>
            <span>{value}</span>
          </div>
          <Slider
            min={min}
            max={Math.max(min + Number.EPSILON, max)}
            value={[value]}
            disabled={max <= min}
            step={props.steps && max > min ? (max - min) / props.steps : 1}
            thumbProps={{
              getAriaLabel: props.label ? () => props.label : undefined,
              inputRef: accessibilityRef,
            }}
            onValueChange={(values) =>
              props.setValue(typeof values === "number" ? values : values[0])
            }
          />
          <Errors messages={props.validationErrors} errorRef={validationErrorsRef} />
        </Field>
      );
    },
  ),
  Tabs: createComponentImplementation(
    TabsApi,
    function SurfaceTabs({ props, buildChild, accessibilityRef }) {
      const [active, setActive] = useState(0);
      const tabs = props.tabs;
      return (
        <Tabs
          value={active < tabs.length ? active : 0}
          onValueChange={(value) => setActive(value as number)}
        >
          <TabsList ref={accessibilityRef}>
            {tabs.map(({ title }, index) => (
              <TabsTrigger key={index} value={index}>
                {title}
              </TabsTrigger>
            ))}
          </TabsList>
          {tabs.map(({ child }, index) => (
            <TabsContent key={index} value={index}>
              {child && buildChild(child)}
            </TabsContent>
          ))}
        </Tabs>
      );
    },
  ),
  Modal: createComponentImplementation(
    ModalApi,
    function SurfaceModal({ props, buildChild, accessibilityRef }) {
      const [open, setOpen] = useState(false);
      return (
        <Dialog open={open} onOpenChange={setOpen}>
          <div role="presentation" onClick={() => setOpen(true)}>
            {props.trigger && buildChild(props.trigger)}
          </div>
          <DialogContent ref={accessibilityRef}>
            <DialogTitle className="sr-only">{m.cedar_otter_dialog()}</DialogTitle>
            {props.content && buildChild(props.content)}
          </DialogContent>
        </Dialog>
      );
    },
  ),
  DateTimeInput: createComponentImplementation(
    DateTimeInputApi,
    function DateTimeField({ props, accessibilityRef, validationErrorsRef }) {
      const id = useId();
      const time = props.enableTime ?? false;
      const date = props.enableDate ?? !time;
      const invalid = props.isValid === false || undefined;
      const value = props.value ?? "";
      const datePart = (raw?: string) => (raw?.includes("-") ? raw.slice(0, 10) : "");
      const timePart = (raw?: string) =>
        raw?.includes(":") ? (raw.split("T")[1] ?? raw).slice(0, 5) : "";
      const setTime = (next: string) => {
        const today = new Date();
        const localDay = new Date(today.getTime() - today.getTimezoneOffset() * 60_000)
          .toISOString()
          .slice(0, 10);
        props.setValue(date && next ? `${datePart(value) || localDay}T${next}:00` : next);
      };
      return (
        <Field data-invalid={invalid}>
          {props.label && (
            <FieldLabel htmlFor={`${id}-${date ? "date" : "time"}`}>{props.label}</FieldLabel>
          )}
          {date && (
            <Input
              id={`${id}-date`}
              type="date"
              ref={accessibilityRef}
              aria-invalid={invalid}
              min={datePart(props.min)}
              max={datePart(props.max)}
              value={datePart(value)}
              onChange={(event) => {
                const next = event.target.value;
                props.setValue(
                  time && next ? `${next}T${value.split("T")[1] || "00:00:00"}` : next,
                );
              }}
            />
          )}
          {time && (
            <Input
              id={`${id}-time`}
              type="time"
              ref={date ? undefined : accessibilityRef}
              aria-invalid={invalid}
              min={timePart(props.min)}
              max={timePart(props.max)}
              value={timePart(value)}
              onChange={(event) => setTime(event.target.value)}
            />
          )}
          <Errors messages={props.validationErrors} errorRef={validationErrorsRef} />
        </Field>
      );
    },
  ),
};

export const shadcnChatCatalog = chatCatalog.copyWith<ReactCatalogComponent>({
  components: Array.from(
    chatCatalog.components.values(),
    (component) => replacements[component.name] ?? component,
  ),
});
