import { env } from "../config/env.js";
import type { EmailMessage } from "./email.service.js";

const brand = "HRMS Cloud";
const brandGreen = "#006b56";
const logoCid = "hrms-cloud-logo";
// The green HRMS Cloud mark from the account pages, rasterized at 2x for email clients.
const logo = Buffer.from([
  "iVBORw0KGgoAAAANSUhEUgAAADwAAAA8CAYAAAA6/NlyAAAACXBIWXMAAAsTAAALEwEAmpwYAAADlklEQVRo3uWbz2sTQRTHx4M/",
  "8PfFX4j+G4qHoqK0B1F6mElQoeAhtjtJi4mHGg/trdRzFb2ICiKlvVkPCqKtVXuxgveAd38QD/6oWvW9maSb9JfJvNnJTnfhsdtA",
  "JvvZeTPvve++MhbVUTi/hQW8A6zIJL8LNsOkKMH5MwvEnDK81p/NwN934PoKWLv6rhdHpnMf3HweIKfh/BNu/q+Zqe++gHEuge2N",
  "H2iPOAY3+Qhu8rc55IqGY04wmTraetCsOAGgLyOAXN7Qc7L8eItcV9xzBroU/CHrSR1wAytFGn7wS8tgQyuzbIpHB9rVtQnc92YM",
  "QBdvcNdZrmOjXdiAb4Ww8SR+sAsu/oxl+A47sN2du2HQt7GFDaFn1b2Sjty57TDQm9jDLkCLd6zvzE7zNYuu4gtsCP3UbE0H4pZ3",
  "sCH0SLOblPAWNty9zzYGe5Hvj0mcpcdpTJAaSCxG1wBs1bXvN5AbR5H880lVRXWLwyp0ZDLrleE1fhaIAnjVVDTFx2pFRyBeWXy6",
  "3+A8xHJ8V1MxP+DDle/ais9Tq5R41p7sqNoLjMtNKAykGLP48NuWWbuqnqU+zXmwfksJ7TqlluCYNqqrJeVeIH5ZgBX2a26eIkMj",
  "W13aKfllC0+xP7qSlF+1EJf7ahONafKajfZA9x4nAk/WqIuoIBJ2YxfqA26CUnwl3OecVkNRFqXN7pAzaUmKa8RZPsm0bkxIKpqJ",
  "s9SjN72HlJyofUaJ5MbAz50LiKhXmwPfZpU3AqYukncPTIgomEnCxXvzAdKH3Iv+qSMEjyxh/vzReACX67d+HZt65AdGCkkDfINz",
  "YJRvzF36h3/AdM3ZM5e2sM2bb1pYvPs3w/w1YU0UPJxhQuKxopoQ7xmmpZbk1xvu13A7sQ4e9gs4c2ozKTRJ/p318oN2JwGURskH",
  "IzFyQq5tTBXp9vaVwci06soP5C1IPEV/gLE1yIaIh4KbF8DarScsybRFsnu7AcaNwpraP07SuZwA21Ev63dv1KCwnIstMDZ92e+9",
  "mNdRAJQKLN7xAfyvynIGrGf5gZNXmbEB1l125eQAK9eGDrdEAeswdSNZwKgdYQtQYoDxuHB6W2SNabEEDtsQZpMDXG0ulfxxcoDD",
  "NT2SHOD6kFVODnC1nNT/AvAnGcC1FZZuKEsIcPj2ok21BjUjIngNXNc9D90y2ECCL67WPPBiNRR7KrDNAN+867bGEpw/KZW0RcD/",
  "AGo+u5VQcPjOAAAAAElFTkSuQmCC",
].join(""), "base64");

export function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

export function createAccountEmail({ email, subject, heading, bodyText, bodyHtml, reason }: {
  email: string;
  subject: string;
  heading: string;
  bodyText: string[];
  bodyHtml: string;
  reason: string;
}): EmailMessage {
  const recipient = escapeHtml(email);
  const mailto = `mailto:${encodeURIComponent(email).replace("%40", "@")}`;
  const footerStart = "This email was sent to";
  const copyright = `© ${new Date().getUTCFullYear()} ${brand}. All rights reserved.`;
  const companyAddress = env.MAIL_COMPANY_ADDRESS;
  const footerLinks = [
    { label: "Help Center", url: env.MAIL_HELP_URL },
    { label: "Privacy Policy", url: env.MAIL_PRIVACY_URL },
    { label: "Terms of Service", url: env.MAIL_TERMS_URL },
  ].filter((link): link is { label: string; url: string } => Boolean(link.url));

  const text = [
    brand, "", heading, ...bodyText,
    "", `${footerStart} ${email} ${reason}`, "", brand,
    ...(companyAddress ? [companyAddress] : []),
    copyright, ...footerLinks.map(({ label, url }) => `${label}: ${url}`),
  ].join("\n");

  const linksHtml = footerLinks.map(({ label, url }) =>
    `<a href="${escapeHtml(url)}" style="color:#343434;text-decoration:underline;">${label}</a>`
  ).join("&nbsp;&nbsp;·&nbsp;&nbsp;");

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;background-color:#eff8f5;font-family:Arial,Helvetica,sans-serif;color:#2d2e2e;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#eff8f5">
    <tr>
      <td align="center" style="padding:3px 7px 15px;">
        <!--[if mso]><table role="presentation" width="552" align="center"><tr><td><![endif]-->
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:552px;">
          <tr>
            <td bgcolor="#ffffff" style="padding:30px 29px 28px;border:1px solid #ededed;border-radius:12px;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td style="padding-right:12px;"><img src="cid:${logoCid}" width="26" height="26" alt="" style="display:block;border:0;"></td>
                  <td style="font-size:23px;line-height:28px;font-weight:700;color:${brandGreen};">${brand}</td>
                </tr>
              </table>
              <h1 style="margin:31px 0 15px;font-size:23px;line-height:29px;font-weight:700;">${escapeHtml(heading)}</h1>
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:29px 29px 0;font-size:12px;line-height:18px;color:#606060;">
              <p style="margin:0 0 22px;">${footerStart} <a href="${mailto}" style="color:${brandGreen};text-decoration:underline;">${recipient}</a> ${escapeHtml(reason)}</p>
              <img src="cid:${logoCid}" width="30" height="30" alt="" style="display:block;border:0;">
              <p style="margin:10px 0 4px;color:#2d2e2e;font-size:13px;">${brand}</p>
              ${companyAddress ? `<p style="margin:0 0 4px;">${escapeHtml(companyAddress)}</p>` : ""}
              <p style="margin:0;font-size:11px;line-height:16px;">${copyright}</p>
              ${linksHtml ? `<p style="margin:8px 0 0;font-size:11px;line-height:16px;">${linksHtml}</p>` : ""}
            </td>
          </tr>
        </table>
        <!--[if mso]></td></tr></table><![endif]-->
      </td>
    </tr>
  </table>
</body>
</html>`;

  return {
    to: email,
    subject,
    text,
    html,
    inlineImages: [{ filename: "hrms-cloud.png", cid: logoCid, contentType: "image/png", content: logo }],
  };
}
