export type ILoginDTO = { password: string } & (
  | { email: string; phone?: never }
  | { phone: string; email?: never }
);
