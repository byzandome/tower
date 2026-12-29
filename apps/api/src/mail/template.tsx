import tokens from "@tower/design-tokens/tokens.json" with { type: "json" };
import {
  Body,
  Button,
  Column,
  Container,
  Head,
  Heading,
  Html,
  Link,
  Preview,
  render,
  Row,
  Section,
  Text,
} from "react-email";
import type { ReactNode } from "react";
import { type Locale, t } from "../i18n/i18n.ts";

export interface EmailContent {
  locale: Locale;
  title: string;
  body: string;
  action: { label: string; url: string };
  /** A caveat about the action, such as when its link expires. */
  note?: string;
  /** The message id, so a Person can quote it to support. */
  messageId: string;
}

/** The HTML of an email, in the look of the sign-in pages, and its plain-text twin. */
export async function renderEmail(content: EmailContent) {
  const ref = t(content.locale, "mail.footer.ref", { id: content.messageId });
  return {
    html: await render(
      <Email
        {...content}
        lang={content.locale}
        preview={content.body}
        fallback={t(content.locale, "mail.action.fallback")}
        footer={ref}
      />,
    ),
    text: [content.title, content.body, content.action.url, content.note, ref]
      .filter(Boolean)
      .join("\n\n"),
  };
}

const { color, glass, size } = tokens;
const { space, text, radius } = size;
const ink = color.ink.$value;
const inkSoft = color["ink-soft"].$value;
const wall = color.wall.$value;
// Mail clients do not blur what is behind a surface, so the glass is its own color without alpha.
const surface = glass["fill-strong"].$value.slice(0, 7);

const styles = {
  body: {
    margin: 0,
    backgroundColor: wall,
    // Clients without gradients keep the plain wall color.
    backgroundImage: `linear-gradient(160deg, ${color.haze.$value}, ${wall} 48%, ${color.sage.$value} 120%)`,
    color: ink,
    fontFamily: "Figtree, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
  },
  container: {
    width: "100%",
    maxWidth: "480px",
    padding: `${space["7"].$value} ${space["4"].$value}`,
  },
  brand: { marginBottom: space["5"].$value },
  window: {
    width: "18px",
    height: "26px",
    backgroundColor: ink,
    borderRadius: "5px 5px 2px 2px",
    verticalAlign: "top",
  },
  pane: {
    width: "8px",
    height: "7px",
    margin: "6px auto 0",
    backgroundColor: color.lamp.$value,
    fontSize: 0,
    lineHeight: 0,
  },
  wordmark: {
    paddingLeft: space["2"].$value,
    fontSize: text.l.$value,
    fontWeight: 700,
    letterSpacing: "-0.02em",
  },
  card: {
    backgroundColor: surface,
    border: `1px solid ${glass.edge.$value.slice(0, 7)}`,
    borderRadius: radius.l.$value,
    padding: space["6"].$value,
  },
  title: {
    margin: `0 0 ${space["3"].$value}`,
    fontSize: text.xl.$value,
    lineHeight: 1.2,
    letterSpacing: "-0.02em",
  },
  paragraph: {
    margin: `0 0 ${space["5"].$value}`,
    fontSize: text.m.$value,
    lineHeight: 1.55,
    color: inkSoft,
  },
  button: {
    backgroundColor: ink,
    color: surface,
    borderRadius: radius.pill.$value,
    padding: `${space["3"].$value} ${space["5"].$value}`,
    fontSize: text.m.$value,
    fontWeight: 600,
  },
  small: { margin: `${space["4"].$value} 0 0`, fontSize: text.s.$value, color: inkSoft },
  link: { color: inkSoft, textDecoration: "underline", wordBreak: "break-all" as const },
  footer: {
    margin: `${space["4"].$value} 0 0`,
    fontSize: text.xs.$value,
    color: color["ink-faint"].$value,
    textAlign: "center" as const,
  },
};

/**
 * The layout of every email Tower sends. Keycloak's emails use it too: `keycloak-theme.tsx` renders
 * it into their theme, wrapping each optional part with `when` so FreeMarker can leave it out.
 */
export function Email({
  lang,
  preview,
  title,
  body,
  action,
  note,
  fallback,
  footer,
  when = (_part, node) => node,
}: {
  lang: string;
  preview: string;
  title: string;
  body: ReactNode;
  action?: EmailContent["action"];
  note?: string;
  /** Introduces the plain link, for when the button does not work. */
  fallback: string;
  footer?: string;
  when?: (part: "title" | "action" | "note", node: ReactNode) => ReactNode;
}) {
  return (
    <Html lang={lang}>
      <Head>
        <meta name="color-scheme" content="light" />
      </Head>
      <Body style={styles.body}>
        <Preview>{preview}</Preview>
        <Container style={styles.container}>
          {/* The wordmark of the sign-in pages: the lit window beside the name. */}
          <Section style={styles.brand}>
            <Row align="left" width="auto">
              <Column style={styles.window}>
                <div style={styles.pane} />
              </Column>
              <Column style={styles.wordmark}>Tower</Column>
            </Row>
          </Section>
          <Section style={styles.card}>
            {when(
              "title",
              <Heading as="h1" style={styles.title}>
                {title}
              </Heading>,
            )}
            <div style={styles.paragraph}>{body}</div>
            {action &&
              when(
                "action",
                <Button href={action.url} style={styles.button}>
                  {action.label}
                </Button>,
              )}
            {note ? when("note", <Text style={styles.small}>{note}</Text>) : null}
            {action &&
              when(
                "action",
                <Text style={styles.small}>
                  {fallback}{" "}
                  <Link href={action.url} style={styles.link}>
                    {action.url}
                  </Link>
                </Text>,
              )}
          </Section>
          {footer ? <Text style={styles.footer}>{footer}</Text> : null}
        </Container>
      </Body>
    </Html>
  );
}
