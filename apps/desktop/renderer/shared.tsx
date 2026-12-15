import { useRef, type ReactNode } from "react";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import {
  Table,
  TableHeader,
  TableHead,
  TableRow,
  TableBody,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
export function Choice({
  label,
  items,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  items: string[];
  value: number;
  onChange: (index: number) => void;
  disabled?: boolean;
}) {
  return (
    <Select
      disabled={disabled}
      value={String(value)}
      onValueChange={(v) => {
        if (v) onChange(Number(v));
      }}
    >
      <SelectTrigger aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item, i) => (
          <SelectItem key={i} value={String(i)}>
            {item}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
export function Grid({
  columns,
  children,
}: {
  columns: string[];
  children: ReactNode;
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {columns.map((c) => (
            <TableHead key={c}>{c}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>{children}</TableBody>
    </Table>
  );
}
export function Panels({ items }: { items: Record<string, ReactNode> }) {
  return (
    <Tabs defaultValue={Object.keys(items)[0]}>
      <TabsList>
        {Object.keys(items).map((name) => (
          <TabsTrigger key={name} value={name}>
            {name}
          </TabsTrigger>
        ))}
      </TabsList>
      {Object.entries(items).map(([name, body]) => (
        <TabsContent key={name} value={name} className="stack">
          {body}
        </TabsContent>
      ))}
    </Tabs>
  );
}
export function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const opener = useRef(document.activeElement);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const el = opener.current;
          if (
            el instanceof HTMLElement &&
            el.isConnected &&
            el !== document.body
          )
            el.focus();
          else document.querySelector("h1")?.focus();
        }}
      >
        <DialogTitle>{title}</DialogTitle>
        {children}
      </DialogContent>
    </Dialog>
  );
}
export function Art({
  index,
  large = false,
}: {
  index: number;
  large?: boolean;
}) {
  const name = (large ? "art" : "mini") + (index % 3);
  return (
    <img
      className={large ? "art" : "size-[22px]"}
      alt=""
      src={new URL(`./assets/${name}.svg`, import.meta.url).href}
    />
  );
}
export function Label({ index, name }: { index: number; name: string }) {
  return (
    <span className="row">
      <Art index={index} />
      {name}
    </span>
  );
}
