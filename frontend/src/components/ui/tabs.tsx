import * as T from "@radix-ui/react-tabs";
import { cn } from "@/lib/utils";

export const Tabs = T.Root;
export const TabsList = ({ className, ...p }: T.TabsListProps) => (
  <T.List className={cn("inline-flex flex-wrap gap-1 rounded-md border border-border bg-background p-1", className)} {...p} />
);
export const TabsTrigger = ({ className, ...p }: T.TabsTriggerProps) => (
  <T.Trigger className={cn("rounded px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors data-[state=active]:bg-muted data-[state=active]:text-foreground", className)} {...p} />
);
export const TabsContent = ({ className, ...p }: T.TabsContentProps) => <T.Content className={cn("mt-4 focus:outline-none", className)} {...p} />;
