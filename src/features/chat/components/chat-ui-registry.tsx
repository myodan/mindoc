import { createRenderer, useBoundProp } from "@json-render/react";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  BellOff,
  Calendar,
  Camera,
  Check,
  CircleAlert,
  CircleHelp,
  CircleUser,
  CreditCard,
  Download,
  Ellipsis,
  EllipsisVertical,
  Eye,
  EyeOff,
  FastForward,
  Folder,
  Heart,
  HeartOff,
  House,
  Image as ImageIcon,
  Info,
  Lock,
  LockOpen,
  Mail,
  MapPin,
  Menu,
  Paperclip,
  Pause,
  Pencil,
  Phone,
  Play,
  Plus,
  Printer,
  RefreshCw,
  Rewind,
  Search,
  Send,
  Settings,
  Share,
  ShoppingCart,
  SkipBack,
  SkipForward,
  Square,
  Star,
  StarHalf,
  StarOff,
  Trash2,
  Upload,
  User,
  Volume,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Children, createContext, useContext, useId, useState } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { Streamdown } from "streamdown";
import type { Components } from "streamdown";

import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "~/components/ui/chart";
import { Checkbox } from "~/components/ui/checkbox";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "~/components/ui/dialog";
import { Field, FieldLabel, FieldLegend, FieldSet } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";
import { Separator } from "~/components/ui/separator";
import { Slider } from "~/components/ui/slider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { Textarea } from "~/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import * as m from "~/paraglide/messages.js";

import { chatMarkdownPlugins } from "../lib/chat-markdown-plugins.js";
import { chatUiCatalog } from "../lib/chat-ui-catalog.js";

export const ChatUiInteractiveContext = createContext(false);

function useControl<T>(value: T | undefined, path: string | undefined) {
  const interactive = useContext(ChatUiInteractiveContext);
  const [current, setValue] = useBoundProp(value, path);
  return { value: current, setValue, disabled: !interactive || !path };
}

const markdownComponents = {
  a: ({ children }) => <>{children}</>,
  img: () => null,
} satisfies Components;

const icons: Record<string, LucideIcon> = {
  accountCircle: CircleUser,
  add: Plus,
  arrowBack: ArrowLeft,
  arrowForward: ArrowRight,
  attachFile: Paperclip,
  calendarToday: Calendar,
  call: Phone,
  camera: Camera,
  check: Check,
  close: X,
  delete: Trash2,
  download: Download,
  edit: Pencil,
  error: CircleAlert,
  event: Calendar,
  fastForward: FastForward,
  favorite: Heart,
  favoriteOff: HeartOff,
  folder: Folder,
  help: CircleHelp,
  home: House,
  info: Info,
  locationOn: MapPin,
  lock: Lock,
  lockOpen: LockOpen,
  mail: Mail,
  menu: Menu,
  moreHoriz: Ellipsis,
  moreVert: EllipsisVertical,
  notifications: Bell,
  notificationsOff: BellOff,
  pause: Pause,
  payment: CreditCard,
  person: User,
  phone: Phone,
  photo: ImageIcon,
  play: Play,
  print: Printer,
  refresh: RefreshCw,
  rewind: Rewind,
  search: Search,
  send: Send,
  settings: Settings,
  share: Share,
  shoppingCart: ShoppingCart,
  skipNext: SkipForward,
  skipPrevious: SkipBack,
  star: Star,
  starHalf: StarHalf,
  starOff: StarOff,
  stop: Square,
  upload: Upload,
  visibility: Eye,
  visibilityOff: EyeOff,
  volumeDown: Volume1,
  volumeMute: Volume,
  volumeOff: VolumeX,
  volumeUp: Volume2,
  warning: CircleAlert,
};

function mediaUrl(raw: string) {
  try {
    const url = new URL(raw);
    if ((url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password) {
      return url.href;
    }
  } catch {
    // A malformed URL must not become a media source.
  }
}

export const ChatUiRenderer = createRenderer(chatUiCatalog, {
  Column: ({ children }) => <div className="flex min-w-0 flex-col gap-2">{children}</div>,
  Row: ({ children }) => <div className="flex min-w-0 flex-wrap items-center gap-2">{children}</div>,
  List: ({ children }) => (
    <ul className="flex min-w-0 list-none flex-col gap-2">
      {Children.map(children, (child) => <li>{child}</li>)}
    </ul>
  ),
  Text: ({ element: { props } }) => {
    switch (props.variant) {
      case "heading":
        return <h3 className="text-base font-semibold">{props.text}</h3>;
      case "caption":
        return <p className="text-xs text-muted-foreground">{props.text}</p>;
      case "markdown":
        return (
          <Streamdown
            mode="static"
            plugins={chatMarkdownPlugins}
            skipHtml
            controls={false}
            components={markdownComponents}
            urlTransform={() => undefined}
          >
            {props.text}
          </Streamdown>
        );
      default:
        return <p className="whitespace-pre-wrap">{props.text}</p>;
    }
  },
  Button: function SurfaceButton({ element: { props }, on }) {
    const interactive = useContext(ChatUiInteractiveContext);
    const press = on("press");
    return (
      <Button
        type="button"
        disabled={!interactive || !press.bound}
        variant={
          props.variant === "primary"
            ? "default"
            : props.variant === "borderless"
              ? "ghost"
              : "outline"
        }
        onClick={press.emit}
      >
        {props.label}
      </Button>
    );
  },
  Chart: ({ element: { props } }) => {
    const titleId = useId();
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
      <figure aria-labelledby={titleId} className="w-full min-w-0">
        <figcaption id={titleId} className="text-sm font-medium">
          {title}
        </figcaption>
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
  },
  Card: ({ element: { props }, children }) => (
    <Card>
      {props.title && (
        <CardHeader>
          <CardTitle>{props.title}</CardTitle>
        </CardHeader>
      )}
      <CardContent>{children}</CardContent>
    </Card>
  ),
  Divider: ({ element: { props } }) => <Separator orientation={props.axis} />,
  TextField: function TextField({ element: { props }, bindings }) {
    const id = useId();
    const { value, setValue, disabled } = useControl(props.value, bindings?.value);
    const control = {
      id,
      disabled,
      "aria-label": props.label ? undefined : props.placeholder || "Text",
      value: value ?? "",
      placeholder: props.placeholder,
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        setValue(event.target.value),
    };
    return (
      <Field data-disabled={disabled || undefined}>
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
      </Field>
    );
  },
  CheckBox: function CheckBox({ element: { props }, bindings }) {
    const { value, setValue, disabled } = useControl(props.value, bindings?.value);
    return (
      <Field data-disabled={disabled || undefined}>
        <FieldLabel>
          <Checkbox
            aria-label={props.label ? undefined : "Checkbox"}
            checked={value ?? false}
            disabled={disabled}
            onCheckedChange={(checked) => setValue(checked)}
          />
          {props.label}
        </FieldLabel>
      </Field>
    );
  },
  ChoicePicker: function ChoicePicker({ element: { props }, bindings }) {
    const labelId = useId();
    const { value, setValue, disabled } = useControl(props.value, bindings?.value);
    const [filter, setFilter] = useState("");
    const selected = value ?? [];
    const multiple = props.variant === "multipleSelection";
    const query = filter.toLowerCase();
    const options = query
      ? props.options.filter(({ label }) => label.toLowerCase().includes(query))
      : props.options;
    return (
      <FieldSet disabled={disabled}>
        <FieldLegend id={labelId}>{props.label || "Options"}</FieldLegend>
        {props.filterable && (
          <Input
            aria-label={m.maple_crane_filter()}
            disabled={disabled}
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
        )}
        {props.displayStyle === "chips" ? (
          <ToggleGroup
            aria-labelledby={labelId}
            className="flex-wrap"
            variant="outline"
            disabled={disabled}
            multiple={multiple}
            value={selected}
            onValueChange={(values) => {
              if (multiple || values.length) setValue(values);
            }}
          >
            {options.map(({ label, value: option }) => (
              <ToggleGroupItem key={option} value={option}>
                {label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        ) : multiple ? (
          <Field>
            {options.map(({ label, value: option }) => (
              <FieldLabel key={option}>
                <Checkbox
                  checked={selected.includes(option)}
                  disabled={disabled}
                  onCheckedChange={(checked) =>
                    setValue(
                      checked ? [...selected, option] : selected.filter((entry) => entry !== option),
                    )
                  }
                />
                {label}
              </FieldLabel>
            ))}
          </Field>
        ) : (
          <RadioGroup
            aria-labelledby={labelId}
            disabled={disabled}
            value={selected[0] ?? null}
            onValueChange={(option) => setValue([option])}
          >
            {options.map(({ label, value: option }) => (
              <FieldLabel key={option}>
                <RadioGroupItem value={option} />
                {label}
              </FieldLabel>
            ))}
          </RadioGroup>
        )}
      </FieldSet>
    );
  },
  Slider: function Range({ element: { props }, bindings }) {
    const { value, setValue, disabled } = useControl(props.value, bindings?.value);
    const min = props.min ?? 0;
    const { max, steps } = props;
    const current = Math.min(Math.max(value ?? 0, min), Math.max(min, max));
    return (
      <Field data-disabled={disabled || max <= min || undefined}>
        <div className="flex justify-between gap-2">
          <span>{props.label}</span>
          <span>{current}</span>
        </div>
        <Slider
          min={min}
          max={max > min ? max : min + 1}
          value={[current]}
          disabled={disabled || max <= min}
          step={steps && steps > 0 && max > min ? (max - min) / steps : 1}
          thumbProps={{ getAriaLabel: () => props.label || "Range" }}
          onValueChange={(values) => {
            const next = typeof values === "number" ? values : values[0];
            if (next !== undefined) setValue(next);
          }}
        />
      </Field>
    );
  },
  Tabs: ({ element: { props }, children }) => (
    <Tabs defaultValue={0}>
      <TabsList>
        {props.titles.map((title, index) => (
          <TabsTrigger key={index} value={index}>
            {title}
          </TabsTrigger>
        ))}
      </TabsList>
      {Children.map(children, (child, index) => <TabsContent value={index}>{child}</TabsContent>)}
    </Tabs>
  ),
  Modal: ({ element: { props }, children }) => (
    <Dialog>
      <DialogTrigger render={<Button type="button" variant="outline" />}>
        {props.triggerLabel}
      </DialogTrigger>
      <DialogContent>
        <DialogTitle className={props.title ? undefined : "sr-only"}>
          {props.title || m.cedar_otter_dialog()}
        </DialogTitle>
        {children}
      </DialogContent>
    </Dialog>
  ),
  DateTimeInput: function DateTimeField({ element: { props }, bindings }) {
    const id = useId();
    const { value: raw, setValue, disabled } = useControl(props.value, bindings?.value);
    const time = props.enableTime ?? false;
    const date = props.enableDate ?? !time;
    const value = raw ?? "";
    const datePart = (entry?: string) => (entry?.includes("-") ? entry.slice(0, 10) : "");
    const timePart = (entry?: string) =>
      entry?.includes(":") ? (entry.split("T")[1] ?? entry).slice(0, 5) : "";
    return (
      <Field data-disabled={disabled || undefined}>
        {props.label && (
          <FieldLabel htmlFor={`${id}-${date ? "date" : "time"}`}>{props.label}</FieldLabel>
        )}
        {date && (
          <Input
            id={`${id}-date`}
            type="date"
            aria-label={props.label ? undefined : "Date"}
            disabled={disabled}
            min={datePart(props.min)}
            max={datePart(props.max)}
            value={datePart(value)}
            onChange={(event) => {
              const next = event.target.value;
              setValue(time && next ? `${next}T${value.split("T")[1] || "00:00:00"}` : next);
            }}
          />
        )}
        {time && (
          <Input
            id={`${id}-time`}
            type="time"
            aria-label={date || !props.label ? "Time" : undefined}
            disabled={disabled}
            min={timePart(props.min)}
            max={timePart(props.max)}
            value={timePart(value)}
            onChange={(event) => {
              const next = event.target.value;
              if (date && next) {
                const today = new Date();
                const localDay = new Date(today.getTime() - today.getTimezoneOffset() * 60_000)
                  .toISOString()
                  .slice(0, 10);
                setValue(`${datePart(value) || localDay}T${next}:00`);
              } else {
                setValue(next);
              }
            }}
          />
        )}
      </Field>
    );
  },
  Image: ({ element: { props } }) => {
    const src = mediaUrl(props.url);
    return src ? (
      <img
        src={src}
        alt={props.alt ?? ""}
        loading="lazy"
        referrerPolicy="no-referrer"
        className="max-w-full rounded-md"
      />
    ) : null;
  },
  Icon: ({ element: { props } }) => {
    const Icon = Object.hasOwn(icons, props.name) ? icons[props.name] : undefined;
    return Icon ? <Icon aria-hidden="true" className="size-5 shrink-0" /> : null;
  },
  Video: ({ element: { props } }) => {
    const src = mediaUrl(props.url);
    return src ? (
      <video src={src} controls playsInline preload="none" className="max-w-full rounded-md" />
    ) : null;
  },
  AudioPlayer: ({ element: { props } }) => {
    const src = mediaUrl(props.url);
    return src ? <audio src={src} controls preload="none" className="max-w-full" /> : null;
  },
});
