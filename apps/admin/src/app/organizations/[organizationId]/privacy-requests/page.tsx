import { ApiForm, Disclosure, Field, formMessages, styles } from "@tower/zone/ui";
import admin from "../../../../lib/admin.module.css";
import { PageHead } from "../../../../lib/table.tsx";
import { workplace } from "../../../../lib/workplace.ts";

type Props = { params: Promise<{ organizationId: string }> };

interface Filed {
  id: string;
  type: "access" | "export" | "correction" | "deletion" | "objection" | "restriction";
  status: "pending" | "completed" | "rejected";
  details: string | null;
  resolutionNote: string | null;
  createdAt: string;
  person: { name: string; email: string };
}

/** The law gives one month to answer (GDPR art. 12.3). */
const due = (createdAt: string) => {
  const date = new Date(createdAt);
  date.setUTCMonth(date.getUTCMonth() + 1);
  return date;
};

export default async function PrivacyRequests({ params }: Props) {
  const { organizationId } = await params;
  const { can, read, locale, t } = await workplace(organizationId, "/privacy-requests");
  const [requests, notices] = await Promise.all([
    read<Filed[]>("/data-subject-requests"),
    // Newest first.
    can("privacy.manage") ? read<{ version: number; content: string }[]>("/privacy-notices") : [],
  ]);
  const day = new Intl.DateTimeFormat(locale, { dateStyle: "long" });
  // What is waiting comes first, from the oldest.
  const ordered = requests.toSorted(
    (a, b) =>
      Number(a.status !== "pending") - Number(b.status !== "pending") ||
      a.createdAt.localeCompare(b.createdAt) * (a.status === "pending" ? 1 : -1),
  );
  const messages = formMessages(t, "requests_queue.conflict");
  return (
    <div className={admin.page}>
      <PageHead title={t("requests_queue.title")} />
      {can("privacy.manage") && (
        <section className={styles.panel}>
          <h2>{t("notice.title")}</h2>
          <p>
            {notices[0]
              ? t("notice.current", { version: String(notices[0].version) })
              : t("privacy.notice.none")}
          </p>
          <Disclosure label={t("notice.new")}>
            <ApiForm
              method="POST"
              action={`/organizations/${organizationId}/privacy-notices`}
              submit={t("notice.publish")}
              messages={formMessages(t)}
            >
              <p className={styles.soft}>{t("notice.explain")}</p>
              <label className={styles.field}>
                {t("notice.content")}
                <textarea
                  name="content"
                  rows={12}
                  maxLength={100_000}
                  defaultValue={notices[0]?.content}
                  required
                />
              </label>
            </ApiForm>
          </Disclosure>
        </section>
      )}
      {ordered.length === 0 && <p>{t("requests_queue.none")}</p>}
      {ordered.map((request) => {
        const action = `/organizations/${organizationId}/data-subject-requests/${request.id}`;
        return (
          <section key={request.id} className={styles.panel}>
            <div className={styles.titled}>
              <h2>{t(`privacy.type.${request.type}`)}</h2>
              <p className={styles.soft}>
                {request.status === "pending"
                  ? t("requests_queue.due", { day: day.format(due(request.createdAt)) })
                  : t(`privacy.status.${request.status}`)}
              </p>
            </div>
            <p>
              <strong>{request.person.name}</strong>,{" "}
              <a href={`mailto:${request.person.email}`}>{request.person.email}</a>
              <br />
              <span className={styles.soft}>
                {t("privacy.requests.filed", { day: day.format(new Date(request.createdAt)) })}
              </span>
            </p>
            {request.details && <p>{request.details}</p>}
            {request.resolutionNote && (
              <p>{t("privacy.requests.answer", { note: request.resolutionNote })}</p>
            )}
            {request.status === "pending" && (
              <div className={styles.actions}>
                {(request.type === "access" || request.type === "export") && (
                  <a href={`/api${action}/export`} download="data.json">
                    {t("requests_queue.data")}
                  </a>
                )}
                <Disclosure label={t("requests_queue.complete")}>
                  <ApiForm
                    method="POST"
                    action={`${action}/complete`}
                    submit={t("requests_queue.complete")}
                    messages={messages}
                  >
                    {request.type === "deletion" && (
                      <p className={styles.alert}>{t("requests_queue.complete.deletion")}</p>
                    )}
                    <Field label={t("requests_queue.note")} name="note" maxLength={2000} />
                  </ApiForm>
                </Disclosure>
                <Disclosure label={t("requests_queue.reject")}>
                  <ApiForm
                    method="POST"
                    action={`${action}/reject`}
                    submit={t("requests_queue.reject")}
                    messages={messages}
                  >
                    <Field label={t("requests_queue.note")} name="note" maxLength={2000} required />
                  </ApiForm>
                </Disclosure>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
