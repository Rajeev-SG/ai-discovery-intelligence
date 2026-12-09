import type { Metadata } from "next";
import Script from "next/script";
import { SiteHeader } from "@/components/site-header";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI Discovery Intelligence",
  description: "A field guide for media buyers and brand marketers on where brands appear in AI answers, shopping recommendations and ads.",
};

// This app is proxied under rajeevg.com/solutions/ai-discovery, so it reports to
// the host site's one web container. The consent default and the loader are the
// same two scripts rajeevg.com's root layout emits; see
// rajeevg.com/docs/google-tagging-stack.md.
const GTM_ID = process.env.NEXT_PUBLIC_GTM_ID ?? "GTM-K2VRQS47";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB">
      <Script id="google-consent-default" strategy="beforeInteractive">
        {`
          window.dataLayer = window.dataLayer || [];
          window.gtag = function gtag(){window.dataLayer.push(arguments);}
          document.documentElement.dataset.analyticsConsent = 'denied';
          window.gtag('consent', 'default', {
            ad_storage: 'denied',
            analytics_storage: 'denied',
            ad_user_data: 'denied',
            ad_personalization: 'denied',
            functionality_storage: 'granted',
            security_storage: 'granted',
            wait_for_update: 500
          });
        `}
      </Script>
      <Script id="google-tag-manager" strategy="afterInteractive">
        {`
          (function(w,d,s,l,i,u){
            w[l]=w[l]||[];
            w[l].push({'gtm.start': new Date().getTime(), event:'gtm.js'});
            var f=d.getElementsByTagName(s)[0],
              j=d.createElement(s),
              dl=l!='dataLayer'?'&l='+l:'';
            j.async=true;
            j.src=u + '/gtm.js?id=' + i + dl;
            f.parentNode.insertBefore(j,f);
          })(window,document,'script','dataLayer',${JSON.stringify(GTM_ID)},'https://www.googletagmanager.com');
        `}
      </Script>
      <body>
        <noscript>
          <iframe
            src={`https://www.googletagmanager.com/ns.html?id=${GTM_ID}`}
            height="0"
            width="0"
            style={{ display: "none", visibility: "hidden" }}
          />
        </noscript>
        <a className="skip-link" href="#content">Skip to content</a>
        <div className="page-shell">
          <SiteHeader />
          <main id="content">{children}</main>
        </div>
      </body>
    </html>
  );
}
