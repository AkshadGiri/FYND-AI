import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-gradient-to-r from-action-from to-action-to text-primary-foreground shadow-action hover:brightness-110",
        outline: "border border-border-strong bg-elevated hover:border-muted-foreground/50 hover:bg-muted",
        ghost: "text-muted-foreground hover:bg-muted hover:text-foreground",
        danger: "border border-bad/30 text-bad hover:bg-bad/10",
      },
      size: { default: "h-9 px-4", sm: "h-8 px-3 text-xs", icon: "size-8" },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> { asChild?: boolean }
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, asChild, ...props }, ref) => {
  const Comp = asChild ? Slot : "button";
  return <Comp ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
});
Button.displayName = "Button";

export const Card = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("rounded-xl border border-border bg-card", className)} {...p} />
);
export const CardHeader = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex items-start justify-between gap-3 px-5 pb-3 pt-4", className)} {...p} />
);
export const CardTitle = ({ className, ...p }: React.HTMLAttributes<HTMLHeadingElement>) => (
  <h2 className={cn("text-section text-foreground", className)} {...p} />
);
export const CardContent = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("px-5 pb-5", className)} {...p} />
);

const badgeVariants = cva("inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm px-2 py-0.5 text-xs font-medium [&_svg]:size-3 [&_svg]:shrink-0", {
  variants: {
    tone: {
      neutral: "bg-muted text-muted-foreground",
      primary: "bg-brand/15 text-primary",
      good: "bg-good/10 text-good",
      warn: "bg-warn/10 text-warn",
      bad: "bg-bad/10 text-bad",
    },
  },
  defaultVariants: { tone: "neutral" },
});
export const Badge = ({ className, tone, ...p }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) => (
  <span className={cn(badgeVariants({ tone }), className)} {...p} />
);

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => (
  <input ref={ref} className={cn("field h-9 w-full px-3 text-base md:text-sm", className)} {...p} />
));
Input.displayName = "Input";

export const Select = ({ className, ...p }: React.SelectHTMLAttributes<HTMLSelectElement>) => (
  <select className={cn("field h-9 px-2 text-sm", className)} {...p} />
);

export const Empty = ({ icon, title, children }: { icon?: React.ReactNode; title: string; children?: React.ReactNode }) => (
  <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center text-muted-foreground">
    {icon}
    <p className="text-sm font-medium text-foreground">{title}</p>
    {children && <div className="max-w-md text-sm">{children}</div>}
  </div>
);

export const ErrorNote = ({ className, ...p }: React.HTMLAttributes<HTMLParagraphElement>) => (
  <p role="alert" className={cn("rounded-md border border-bad/30 bg-bad/5 px-3 py-2 text-sm text-bad", className)} {...p} />
);

/** One figure with its explanation. Tiles sit side by side in a MetricStrip. */
export function MetricCard({ label, value, hint, icon }: { label: string; value: React.ReactNode; hint?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="min-w-0 bg-card p-4 transition-colors hover:bg-elevated sm:p-5">
      <div className="flex items-center gap-2 text-meta text-muted-foreground [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-primary">{icon}{label}</div>
      <div className="mt-2 text-metric tabular-nums">{value}</div>
      {hint && <div className="mt-1 text-meta text-muted-foreground">{hint}</div>}
    </div>
  );
}
export const MetricStrip = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("grid gap-px overflow-hidden rounded-xl border border-border bg-border", className)} {...p} />
);
