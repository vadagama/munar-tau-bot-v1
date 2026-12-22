import { useEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { Dialog, DropdownMenu, Popover as Popup } from "radix-ui";
import { Button } from "@munar/ui";
import { X } from "lucide-react";

interface DialogProps {
  title: ReactNode;
  open: boolean;
  children?: ReactNode;
  footer?: ReactNode;
  closeDisabled?: boolean;
  closeLabel?: string;
  keyboard?: boolean;
  maskClosable?: boolean;
}
function Surface({ title, open, footer, children, closeDisabled, closeLabel = "Закрыть", keyboard = true, maskClosable = true,
  onClose, width, side, extra, className, bodyStyle }: DialogProps & {
  onClose: () => void;
  width?: CSSProperties["width"];
  side?: "left" | "right";
  extra?: ReactNode;
  className?: string;
  bodyStyle?: CSSProperties;
}) {
  const opener = useRef<HTMLElement | null>(null);
  return <Dialog.Root open={open} onOpenChange={value => { if (!value) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="ui-scrim" data-slot="dialog-overlay" />
      <Dialog.Content className={["ui-dialog", className].filter(Boolean).join(" ")}
        data-slot={side ? "sheet-content" : "dialog-content"} data-side={side} style={{width}}
        aria-describedby={undefined}
        onOpenAutoFocus={() => { opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }}
        onCloseAutoFocus={event => { if (opener.current?.isConnected) { event.preventDefault(); opener.current.focus({ preventScroll: true }); } }}
        onEscapeKeyDown={event => { if (!keyboard) event.preventDefault(); }}
        onPointerDownOutside={event => { if (!maskClosable) event.preventDefault(); }}>
        <header className="ui-dialog-header" data-slot="dialog-header">
          <Dialog.Title className="ui-dialog-title">{title}</Dialog.Title>{extra}
          <Dialog.Close asChild>
            <Button type="button" variant="ghost" size="icon-sm" className="ui-dialog-close"
              disabled={closeDisabled} aria-label={closeLabel} title={closeLabel}><X aria-hidden /></Button>
          </Dialog.Close>
        </header>
        <div className="ui-dialog-body" data-slot="dialog-body" style={bodyStyle}>{children}</div>
        {footer != null && <footer className="ui-dialog-footer" data-slot="dialog-footer">{footer}</footer>}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
export function Drawer({ onClose, rootClassName, placement = "right", afterOpenChange, styles, ...props }: DialogProps & {
  onClose: () => void;
  rootClassName?: string;
  width?: CSSProperties["width"];
  placement?: "right" | "left";
  extra?: ReactNode;
  afterOpenChange?: (open: boolean) => void;
  styles?: { body?: CSSProperties };
}) {
  const callback = useRef(afterOpenChange);
  callback.current = afterOpenChange;
  useEffect(() => { callback.current?.(props.open); }, [props.open]);
  return <Surface {...props} onClose={onClose} side={placement} className={rootClassName} bodyStyle={styles?.body} />;
}
export function Modal({ onCancel, onOk, okText = "ОК", cancelText = "Отмена", footer, okButtonProps, confirmLoading, ...props }: DialogProps & {
  onCancel: () => void;
  onOk?: () => void;
  okText?: ReactNode;
  cancelText?: ReactNode;
  okButtonProps?: { danger?: boolean; loading?: boolean; disabled?: boolean };
  confirmLoading?: boolean;
}) {
  const busy = okButtonProps?.loading || confirmLoading;
  return <Surface {...props} onClose={onCancel} footer={footer === undefined ? <>
    <Button variant="outline" onClick={onCancel}>{cancelText}</Button>
    <Button variant={okButtonProps?.danger ? "destructive" : "default"} disabled={busy || okButtonProps?.disabled}
      aria-busy={busy || undefined} onClick={onOk}>{okText}</Button>
  </> : footer} />;
}
export function Popover({children, content}: {children: ReactElement; content: ReactNode; trigger?: "click"; placement?: "bottomRight"}) {
  return <Popup.Root><Popup.Trigger asChild>{children}</Popup.Trigger><Popup.Portal>
    <Popup.Content className="ui-popover" sideOffset={6} align="end" aria-label="Настройка колонок">{content}</Popup.Content>
  </Popup.Portal></Popup.Root>;
}
export function Popconfirm({children, title, description, okText = "ОК", cancelText = "Отмена", okButtonProps, onConfirm}: {
  children: ReactElement; title: ReactNode; description?: ReactNode; okText?: string; cancelText?: string;
  okButtonProps?: { danger?: boolean; loading?: boolean }; onConfirm?: () => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  return <Popup.Root open={open} onOpenChange={setOpen}><Popup.Trigger asChild>{children}</Popup.Trigger>
    <Popup.Portal><Popup.Content className="ui-popover" aria-label={typeof title === "string" ? title : "Подтверждение"} sideOffset={8}>
      <strong>{title}</strong>{description && <p>{description}</p>}
      <div className="ui-confirm-actions"><Popup.Close asChild><Button variant="outline" size="sm">{cancelText}</Button></Popup.Close>
        <Button size="sm" variant={okButtonProps?.danger ? "destructive" : "default"} disabled={okButtonProps?.loading}
          onClick={async () => { await onConfirm?.(); setOpen(false); }}>{okText}</Button></div>
    </Popup.Content></Popup.Portal>
  </Popup.Root>;
}
export function Dropdown({ children, menu }: { children: ReactElement; trigger?: string[];
  menu: {items: {key: string; label: ReactNode; disabled?: boolean; onClick?: () => void}[]};
}) {
  return <DropdownMenu.Root><DropdownMenu.Trigger asChild>{children}</DropdownMenu.Trigger><DropdownMenu.Portal>
    <DropdownMenu.Content className="ui-popover ui-dropdown" align="end" sideOffset={6}>
      {menu.items.map(item => <DropdownMenu.Item key={item.key} disabled={item.disabled} onSelect={item.onClick}>{item.label}</DropdownMenu.Item>)}
    </DropdownMenu.Content>
  </DropdownMenu.Portal></DropdownMenu.Root>;
}
