import FormAuth, { type ModoAuth } from "./FormAuth";

const ERROS: Record<string, string> = {
  link: "O link expirou ou já foi usado. Peça um novo abaixo.",
};

export default async function PaginaLogin({
  searchParams,
}: {
  searchParams: Promise<{ modo?: string; erro?: string }>;
}) {
  const { modo, erro } = await searchParams;
  const m: ModoAuth = modo === "cadastro" || modo === "recuperar" ? modo : "login";
  // a chave força o formulário a recomeçar ao trocar de modo pelos links
  return <FormAuth key={m} modo={m} erroInicial={erro ? ERROS[erro] : undefined} />;
}
