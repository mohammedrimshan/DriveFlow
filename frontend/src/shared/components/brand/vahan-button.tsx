import { Button as SharedButton, type VahanButtonProps } from "@/shared/components/ui/button";

export function Button(props: Omit<VahanButtonProps, "appearance">) {
  return <SharedButton {...props} appearance="vahan" />;
}
