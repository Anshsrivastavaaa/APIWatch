// Adapted from shadcn/ui, New York style. See LICENSE.md in this directory.
import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "./cn"
import * as Slot from "@radix-ui/react-slot"

const buttonVariants = cva(
  "inline-flex shrink-0 items-center gap-2 rounded-md text-sm font-medium whitespace-nowrap",
  {
    variants: {
      variant: {
        default: "primary",
        destructive: "destructive",
        outline: "secondary",
        ghost: "ghost",
      },
      size: { default: "", sm: "compact", icon: "icon-button" },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
