import { type ReactNode, useEffect, useRef, useState } from "react";
import { CodePanel } from "./CodePanel";
import { handoff, readInviteFromHash } from "./handoff";
import { Person } from "./Person";
import { type Section, SlotsContext, slotKey } from "./pane";
import { type Region, regionsNamed } from "./regions";
import { ThemeToggle } from "./ThemeToggle";

const NPM = "https://www.npmjs.com/package/@sayedhfatimi/convex-access";
const COMPONENT_REPO = "https://github.com/sayedhfatimi/convex-access";
const DOCS = "https://convex-access.dev";
const DEMO_REPO = "https://github.com/sayedhfatimi/convex-access-demo";

type Register = (key: string, el: HTMLElement | null) => void;

/** A section: Person A and Person B side by side, beside the code that drives them. */
function Demo({
  id,
  title,
  intro,
  code,
  register,
}: {
  id: Section;
  title: string;
  intro: ReactNode;
  code: Region[];
  register: Register;
}) {
  return (
    <section className="demo" id={id} aria-labelledby={`${id}-title`}>
      <div className="live">
        <h2 id={`${id}-title`}>{title}</h2>
        <div className="intro">{intro}</div>
        <div className="people">
          {(["a", "b"] as const).map((slot) => (
            <div
              key={slot}
              className={`person person-${slot}`}
              ref={(el) => register(slotKey(id, slot), el)}
            />
          ))}
        </div>
      </div>
      <div className="code-column">
        {code.map((entry) => (
          <CodePanel key={`${entry.file}#${entry.region}`} {...entry} />
        ))}
      </div>
    </section>
  );
}

export function App() {
  const slots = useRef(new Map<string, HTMLElement>());
  const register: Register = (key, el) => {
    if (el) slots.current.set(key, el);
    else slots.current.delete(key);
  };
  // The people render into the sections, so they wait for the sections.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // An invitation link opens in Person B's accept box, on load or when
    // pasted into this tab.
    const take = () => {
      const token = readInviteFromHash(window.location);
      if (token) handoff.give("b", token);
    };
    take();
    setReady(true);
    window.addEventListener("hashchange", take);
    return () => window.removeEventListener("hashchange", take);
  }, []);

  return (
    <>
      <header className="site">
        <ThemeToggle />
        <h1>
          <img
            className="on-light"
            src="/brand/convex-access.svg"
            alt="convex-access"
          />
          <img
            className="on-dark"
            src="/brand/convex-access.on-dark.svg"
            alt="convex-access"
          />
        </h1>
        <p className="tagline">Access for Convex, any sign-in.</p>
        <p className="lede">
          A Convex component for who may do what, and where: roles, memberships,
          invitations, time-limited grants and an audit trail, checked on the
          server with any sign-in provider. Below, two real signed-in people
          share a workspace, and every refusal you see is the server&apos;s.
        </p>
        <p>Everything below is live, beside the code that drives it.</p>
        <nav>
          <a href={NPM}>npm</a>
          <a href={COMPONENT_REPO}>Component on GitHub</a>
          <a href={DOCS}>Docs</a>
          <a href={DEMO_REPO}>This demo&apos;s source</a>
        </nav>
      </header>
      <main>
        <Demo
          id="signin"
          title="Two people, side by side"
          intro={
            <p>
              Each pane is its own real Convex Auth session, with its own
              client: a fresh account with a generated name, and no password to
              remember. A second browser works too.
            </p>
          }
          code={regionsNamed("signup", "new-person")}
          register={register}
        />
        <Demo
          id="workspaces"
          title="Scopes and ownership"
          intro={
            <p>
              Creating a workspace makes a scope. The server mints its id, and
              its creator becomes the owner with the role <code>admin</code>.
              Each person sees only their own workspaces.
            </p>
          }
          code={regionsNamed("create", "my-scopes")}
          register={register}
        />
        <Demo
          id="invitations"
          title="Invitations"
          intro={
            <p>
              Invite with a role, or with a time-limited admin grant instead.
              The raw token appears once: hand it to the other person on this
              page, or copy a link that carries it in the fragment.
            </p>
          }
          code={regionsNamed("invite", "accept")}
          register={register}
        />
        <Demo
          id="permissions"
          title="Roles and permissions, live"
          intro={
            <p>
              Each pane shows its own permissions for its workspace. The cards
              give them something to act on: adding needs{" "}
              <code>cards.write</code>, removing someone else&apos;s needs{" "}
              <code>cards.moderate</code>. No button is disabled for lack of a
              permission, so a refusal comes from the server.
            </p>
          }
          code={regionsNamed("policy", "permissions", "remove")}
          register={register}
        />
        <Demo
          id="members"
          title="Members"
          intro={
            <p>
              An admin changes roles, suspends and resumes, removes, and hands
              over ownership; anyone can leave. The other pane changes the
              moment it happens. A temporary admin can&apos;t hand out access:
              the grant kind is declared <code>delegate: false</code>, so the
              component refuses it and the demo says why.
            </p>
          }
          code={regionsNamed("assign", "grant-kind", "hand-out")}
          register={register}
        />
        <Demo
          id="grants"
          title="Time-limited grants"
          intro={
            <p>
              A grant gives a member <code>admin</code> for 1, 2 or 5 minutes.
              At its exact expiry the component&apos;s scheduled job closes it:
              the permissions drop back on their own, and the trail records{" "}
              <code>grant.expired</code>.
            </p>
          }
          code={regionsNamed("open")}
          register={register}
        />
        <Demo
          id="audit"
          title="Audit trail"
          intro={
            <p>
              Every change, newest first. Reading it needs{" "}
              <code>audit.read</code>; people appear by their generated names.
            </p>
          }
          code={regionsNamed("audit")}
          register={register}
        />
        <section className="limits" aria-labelledby="limits-title">
          <h2 id="limits-title">What this demo can&apos;t show, and why</h2>
          <ul>
            <li>
              <strong>Step-up</strong> (<code>freshWithin</code>): Convex Auth
              reports no verification time, so it would always refuse with{" "}
              <code>REVERIFY</code>.{" "}
              <a href={`${DOCS}/get-started/convex-auth/#what-it-cant-do`}>
                Docs
              </a>
            </li>
            <li>
              <strong>Email-bound invitations</strong>: Convex Auth 2.1.0 tokens
              carry no email claim, so invitations here are bearer.{" "}
              <a href={`${DOCS}/invitations/#three-ways-to-bind`}>Docs</a>
            </li>
            <li>
              <strong>Staff reach and issuer locking</strong>: one sign-in
              provider means one issuer.{" "}
              <a href={`${DOCS}/staff-reach/`}>Docs</a>
            </li>
            <li>
              <strong>Machine callers</strong> (<code>verifiedCaller</code>):
              nothing here calls without a person.{" "}
              <a href={`${DOCS}/machine-callers/`}>Docs</a>
            </li>
            <li>
              <strong>Erasure</strong>: it runs, in the 5-minute clean-up, but
              has no panel. <a href={`${DOCS}/audit-and-erasure/`}>Docs</a>
            </li>
          </ul>
        </section>
        {ready && (
          <SlotsContext value={slots.current}>
            <Person slot="a" />
            <Person slot="b" />
          </SlotsContext>
        )}
      </main>
      <footer className="site">
        <p>
          No cookies, no analytics. Each pane keeps its sign-in in this
          browser&apos;s local storage. Everyone and everything here is deleted
          24 hours after sign-up.
        </p>
        <a
          className="endorsement"
          href="https://valeon.blog/about/"
          aria-label="A Valeon project"
        >
          <img
            className="on-light"
            src="/brand/valeon-endorsement.svg"
            alt=""
          />
          <img
            className="on-dark"
            src="/brand/valeon-endorsement.on-dark.svg"
            alt=""
          />
        </a>
      </footer>
    </>
  );
}
