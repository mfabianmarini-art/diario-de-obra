import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const PUBLICAS = ["/login", "/cadastro"];
const TROCA_SENHA = "/trocar-senha";

export async function middleware(request: NextRequest) {
  // link de e-mail: a rota cria a sessão sozinha, com ou sem login prévio
  if (request.nextUrl.pathname.startsWith("/auth/")) return NextResponse.next({ request });

  let resposta = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(lista: { name: string; value: string; options: CookieOptions }[]) {
          lista.forEach(({ name, value }) => request.cookies.set(name, value));
          resposta = NextResponse.next({ request });
          lista.forEach(({ name, value, options }) => resposta.cookies.set(name, value, options));
        },
      },
    }
  );

  const { data } = await supabase.auth.getUser();
  const caminho = request.nextUrl.pathname;
  const publica = PUBLICAS.some((p) => caminho.startsWith(p));

  if (!data.user && !publica) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("de", caminho);
    return NextResponse.redirect(url);
  }

  if (data.user && publica) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    return NextResponse.redirect(url);
  }

  // senha provisória: até trocar, a pessoa só acessa a tela de troca.
  // Quem chega pelo "esqueci a senha" usa a mesma tela, sem ficar preso a ela.
  const trocarSenha = data.user?.app_metadata?.trocar_senha === true;
  if (trocarSenha && !caminho.startsWith(TROCA_SENHA)) {
    const url = request.nextUrl.clone();
    url.pathname = TROCA_SENHA;
    url.search = "";
    return NextResponse.redirect(url);
  }

  return resposta;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|icone.*\\.png).*)"],
};
