import * as React from "react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { whatsappButtonClassName } from "@/components/whatsapp/whatsapp-brand";
import { WhatsappIcon } from "@/components/whatsapp/whatsapp-icon";

type WhatsappButtonProps = ButtonProps & {
  showIcon?: boolean;
  iconSize?: number;
};

export function WhatsappButton({
  className,
  children,
  showIcon = true,
  iconSize = 18,
  ...props
}: WhatsappButtonProps) {
  return (
    <Button className={cn(whatsappButtonClassName, className)} {...props}>
      {showIcon ? <WhatsappIcon size={iconSize} /> : null}
      {children}
    </Button>
  );
}
