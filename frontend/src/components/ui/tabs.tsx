import * as T from "@radix-ui/react-tabs";
import { cn } from "@/lib/utils";

export const Tabs = T.Root;
export const TabsList = ({ className, ...p }: T.TabsListProps) => (
  <T.List className={cn("flex flex-wrap gap-x-5 border-b border-border", className)} {...p} />
);
export const TabsTrigger = ({ className, ...p }: T.TabsTriggerProps) => (
  <T.Trigger className={cn("-mb-px border-b-2 border-transparent py-2.5 text-sm text-muted-foreground transition-colors hover:text-foreground data-[state=active]:border-brand data-[state=active]:font-medium data-[state=active]:text-foreground", className)} {...p} />
);
export const TabsContent = ({ className, ...p }: T.TabsContentProps) => <T.Content className={cn("mt-4 focus:outline-none", className)} {...p} />;
