import { forwardRef, type ComponentProps } from "react";
import type { LucideIcon } from "lucide-react";
import { Tooltip } from "radix-ui";
import { Button } from "./cabinet-button";

type Props = Omit<ComponentProps<typeof Button>, "children" | "icon" | "size"> & {
  label: string;
  icon: LucideIcon;
};

export const RowActionButton = forwardRef<HTMLButtonElement, Props>(function RowActionButton({
  label, icon: Icon, ...props
}, ref) {
  return <Tooltip.Root>
    <Tooltip.Trigger asChild>
      <Button {...props} ref={ref} className="ui-row-action-button" size="icon" aria-label={label} icon={<Icon aria-hidden />} />
    </Tooltip.Trigger>
    <Tooltip.Portal>
      <Tooltip.Content className="ui-row-action-tooltip" sideOffset={6}>{label}</Tooltip.Content>
    </Tooltip.Portal>
  </Tooltip.Root>;
});
