import { redirect } from "next/navigation";
import { confirmar } from "./actions";

// Destino dos links enviados por e-mail (recuperação de senha).
// Aceita os dois formatos que o Supabase pode mandar:
//  - token_hash + type: funciona mesmo abrindo o e-mail em outro aparelho
//    (exige o modelo de e-mail ajustado, ver README);
//  - code: o formato padrão, que só funciona no mesmo navegador do pedido.
export default async function PaginaConfirmar({
  searchParams,
}: {
  searchParams: Promise<{ token_hash?: string; type?: string; code?: string; next?: string }>;
}) {
  const p = await searchParams;
  if (!(p.token_hash && p.type) && !p.code) redirect("/login?modo=recuperar&erro=link");

  return (
    <div className="auth">
      <span className="mark">
        CAPE<small>Consultoria, Avaliações e Perícias de Engenharia</small>
      </span>

      <h2>Criar senha nova</h2>
      <p className="sub">Toque em continuar para confirmar que foi você quem pediu.</p>

      <form action={confirmar}>
        <input type="hidden" name="token_hash" value={p.token_hash ?? ""} />
        <input type="hidden" name="type" value={p.type ?? ""} />
        <input type="hidden" name="code" value={p.code ?? ""} />
        <input type="hidden" name="next" value={p.next ?? "/trocar-senha"} />
        <button className="btn primary" type="submit">
          Continuar
        </button>
      </form>
    </div>
  );
}
