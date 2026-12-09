import { safeNext } from "@/lib/auth";

export const metadata = { title: "Sign in" };

export default async function LoginPage(props: PageProps<"/login">) {
  const { next, error } = await props.searchParams;
  return (
    <div className="login">
      <form method="post" action="/api/login">
        <h1>ResearchMind</h1>
        <p className="muted">This brain is private.</p>
        <input type="hidden" name="next" value={safeNext(next)} />
        <input type="password" name="password" placeholder="Password" autoFocus required />
        {error === "wrong" && <p className="error">Wrong password.</p>}
        {error === "unset" && <p className="error">SITE_PASSWORD isn’t set on the server.</p>}
        <button>Unlock</button>
      </form>
    </div>
  );
}
