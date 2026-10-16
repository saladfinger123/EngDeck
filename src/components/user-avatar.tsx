import { cn } from "@/lib/utils";
import { initials } from "@/lib/labels";

type Props = {
  user: { displayName: string; avatarColor?: string | null } | null | undefined;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
};

const sizes = {
  xs: "size-5 text-[9px]",
  sm: "size-6 text-[10px]",
  md: "size-8 text-xs",
  lg: "size-10 text-sm",
};

export function UserAvatar({ user, size = "sm", className }: Props) {
  if (!user) {
    return (
      <span
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-full border border-dashed border-muted-foreground/40",
          sizes[size],
          className,
        )}
      />
    );
  }
  return (
    <span
      title={user.displayName}
      className={cn(
        "inline-flex shrink-0 select-none items-center justify-center rounded-full font-medium text-white",
        sizes[size],
        className,
      )}
      style={{ backgroundColor: user.avatarColor ?? "#6366f1" }}
    >
      {initials(user.displayName)}
    </span>
  );
}
