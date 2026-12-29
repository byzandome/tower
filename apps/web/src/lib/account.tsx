import type { Locale } from "@tower/zone";
import { ApiForm, Disclosure, Field, formMessages, Select, styles, type T } from "@tower/zone/ui";
import own from "./account.module.css";

export interface Credential {
  id: string;
  name: string | null;
  createdAt: string | null;
}

export interface Security {
  password: Credential | null;
  passkeys: Credential[];
  secondFactors: Credential[];
  sessions: {
    id: string;
    address: string | null;
    startedAt: string;
    lastSeenAt: string;
    current: boolean;
  }[];
}

const TYPES = ["access", "export", "correction", "restriction", "objection", "deletion"] as const;

export interface Privacy {
  id: string;
  name: string;
  member: boolean;
  notice: { version: number; content: string; acceptedAt: string | null } | null;
  blockers: ("owns_client_account" | "last_administrator")[];
  requests: {
    id: string;
    type: (typeof TYPES)[number];
    status: "pending" | "completed" | "rejected";
    details: string | null;
    resolutionNote: string | null;
    createdAt: string;
  }[];
}

const day = (locale: Locale, instant: string) =>
  new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(new Date(instant));

/** Keycloak asks for it on its own pages and comes back here (ADR 0027). A plain link: the shell's. */
function AccountAction({ action, label }: { action: string; label: string }) {
  return (
    <a className={own.action} href={`/auth/login?returnTo=%2Faccount&action=${action}`}>
      {label}
    </a>
  );
}

function Credentials(props: { t: T; locale: Locale; items: Credential[] }) {
  const { t, locale } = props;
  return (
    <ul className={styles.list}>
      {props.items.map(({ id, name, createdAt }) => (
        <li key={id} className={styles.row}>
          <span>
            <strong>{name ?? t("security.unnamed")}</strong>
            {createdAt && (
              <>
                <br />
                <span className={styles.soft}>
                  {t("security.added", { day: day(locale, createdAt) })}
                </span>
              </>
            )}
          </span>
          <AccountAction action={`delete_credential:${id}`} label={t("security.remove")} />
        </li>
      ))}
    </ul>
  );
}

export function SecurityPanel({
  t,
  locale,
  security,
}: {
  t: T;
  locale: Locale;
  security: Security;
}) {
  const messages = formMessages(t);
  const { password, passkeys, secondFactors, sessions } = security;
  return (
    <section className={styles.panel}>
      <h2>{t("security.title")}</h2>
      <div className={styles.actions}>
        <h3>{t("security.password")}</h3>
        {password?.createdAt && (
          <p className={styles.soft}>
            {t("security.password.since", { day: day(locale, password.createdAt) })}
          </p>
        )}
        <AccountAction action="UPDATE_PASSWORD" label={t("security.password.change")} />
      </div>
      <div className={styles.actions}>
        <h3>{t("security.passkeys")}</h3>
        <p className={styles.soft}>{t("security.passkeys.explain")}</p>
        {passkeys.length === 0 ? (
          <p>{t("security.passkeys.none")}</p>
        ) : (
          <Credentials t={t} locale={locale} items={passkeys} />
        )}
        <AccountAction action="webauthn-register-passwordless" label={t("security.passkeys.add")} />
      </div>
      <div className={styles.actions}>
        <h3>{t("security.factors")}</h3>
        <p className={styles.soft}>{t("security.factors.explain")}</p>
        <Credentials t={t} locale={locale} items={secondFactors} />
        <AccountAction action="CONFIGURE_TOTP" label={t("security.factors.add")} />
      </div>
      <div className={styles.actions}>
        <h3>{t("security.sessions")}</h3>
        <p className={styles.soft}>{t("security.sessions.delay")}</p>
        <ul className={styles.list}>
          {sessions.map(({ id, address, lastSeenAt, current }) => (
            <li key={id} className={styles.row}>
              <span>
                <strong>
                  {t(current ? "security.sessions.current" : "security.sessions.other")}
                </strong>
                <br />
                <span className={styles.soft}>
                  {t("security.sessions.seen", {
                    when: new Intl.DateTimeFormat(locale, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(new Date(lastSeenAt)),
                    address: address ?? "?",
                  })}
                </span>
              </span>
              {!current && (
                <ApiForm
                  method="DELETE"
                  action={`/me/security/sessions/${encodeURIComponent(id)}`}
                  submit={t("security.sessions.end")}
                  messages={messages}
                />
              )}
            </li>
          ))}
        </ul>
        {sessions.some(({ current }) => !current) && (
          <ApiForm
            method="POST"
            action="/me/security/sessions/end-others"
            body={{}}
            submit={t("security.sessions.end_others")}
            messages={messages}
          />
        )}
      </div>
    </section>
  );
}

function Organization({
  t,
  locale,
  organization,
}: {
  t: T;
  locale: Locale;
  organization: Privacy;
}) {
  const { id, name, member, notice, requests } = organization;
  const messages = formMessages(t, "privacy.requests.conflict");
  return (
    <div className={styles.actions}>
      <h3>{name}</h3>
      {member &&
        (notice ? (
          <>
            <Disclosure label={t("privacy.notice", { version: String(notice.version) })}>
              <p className={own.notice}>{notice.content}</p>
            </Disclosure>
            {notice.acceptedAt ? (
              <p className={styles.soft}>
                {t("privacy.notice.accepted", { day: day(locale, notice.acceptedAt) })}
              </p>
            ) : (
              <ApiForm
                method="POST"
                action={`/organizations/${id}/privacy-notice/accept`}
                body={{ version: notice.version }}
                submit={t("privacy.notice.accept")}
                messages={messages}
              />
            )}
          </>
        ) : (
          <p className={styles.soft}>{t("privacy.notice.none")}</p>
        ))}
      {requests.length > 0 && (
        <>
          <h4>{t("privacy.requests")}</h4>
          <ul className={styles.list}>
            {requests.map((request) => (
              <li key={request.id} className={styles.row}>
                <span>
                  <strong>{t(`privacy.type.${request.type}`)}</strong>:{" "}
                  {t(`privacy.status.${request.status}`)}
                  <br />
                  <span className={styles.soft}>
                    {t("privacy.requests.filed", { day: day(locale, request.createdAt) })}
                  </span>
                  {request.resolutionNote && (
                    <>
                      <br />
                      {t("privacy.requests.answer", { note: request.resolutionNote })}
                    </>
                  )}
                </span>
                {request.status === "pending" && (
                  <ApiForm
                    method="DELETE"
                    action={`/me/data-subject-requests/${request.id}`}
                    submit={t("privacy.requests.withdraw")}
                    messages={messages}
                  />
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {member && (
        <Disclosure label={t("privacy.requests.new")}>
          <ApiForm
            method="POST"
            action={`/organizations/${id}/data-subject-requests`}
            submit={t("privacy.requests.submit")}
            messages={messages}
          >
            <Select
              label={t("privacy.requests.type")}
              name="type"
              options={TYPES.filter((type) => type !== "deletion").map((value) => ({
                value,
                label: t(`privacy.type.${value}`),
              }))}
            />
            <Field
              label={t("privacy.requests.details")}
              hint={t("privacy.requests.details.hint")}
              name="details"
              maxLength={2000}
            />
          </ApiForm>
        </Disclosure>
      )}
    </div>
  );
}

export function PrivacyPanel({ t, locale, privacy }: { t: T; locale: Locale; privacy: Privacy[] }) {
  return (
    <section className={styles.panel}>
      <h2>{t("privacy.title")}</h2>
      <div className={styles.actions}>
        <a className={own.action} href="/api/me/data" download>
          {t("privacy.download")}
        </a>
        <p className={styles.soft}>{t("privacy.download.explain")}</p>
      </div>
      {privacy.map((organization) => (
        <Organization key={organization.id} t={t} locale={locale} organization={organization} />
      ))}
      <p className={styles.soft}>{t("privacy.authority")}</p>
    </section>
  );
}

export function DeletionPanel({ t, privacy }: { t: T; privacy: Privacy[] }) {
  const blocked = privacy.flatMap(({ name, blockers }) =>
    blockers.map((blocker) => t(`deletion.blocked.${blocker}`, { organization: name })),
  );
  const pending = privacy.some(({ requests }) =>
    requests.some(({ type, status }) => type === "deletion" && status === "pending"),
  );
  return (
    <section className={styles.panel}>
      <h2>{t("deletion.title")}</h2>
      <p>{t("deletion.explain")}</p>
      {blocked.length > 0 ? (
        blocked.map((reason) => <p key={reason}>{reason}</p>)
      ) : pending ? (
        <p role="status">{t("deletion.pending")}</p>
      ) : (
        <Disclosure label={t("deletion.title")}>
          <ApiForm
            method="POST"
            action="/me/account-deletion"
            body={{}}
            submit={t("deletion.submit")}
            messages={formMessages(t, "form.conflict", "deletion.sent")}
          >
            <label className={own.confirm}>
              <input type="checkbox" name="_confirm" required />
              {t("deletion.confirm")}
            </label>
          </ApiForm>
        </Disclosure>
      )}
    </section>
  );
}
