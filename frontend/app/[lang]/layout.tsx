import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import "../globals.css";
import { LANGS, htmlLang, isLang, t, type Lang } from "@/i18n";
import LanguageSwitcher from "./LanguageSwitcher";
import HeaderMarinaFilter from "./HeaderMarinaFilter";
import HeaderTopNav from "./HeaderTopNav";

type Props = {
  children: React.ReactNode;
  params: Promise<{ lang: string }>;
};

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang: raw } = await params;
  const lang: Lang = isLang(raw) ? raw : "en";
  // Lets owners add Sharmar to the Home Screen (iPhone push notifications need it).
  return {
    manifest: `/${lang}/manifest.webmanifest`,
    appleWebApp: { capable: true, title: "Sharmar", statusBarStyle: "black-translucent" },
    icons: { apple: "/brand/apple-touch-icon.png" },
  };
}

export function generateStaticParams() {
  return LANGS.map((lang) => ({ lang }));
}

export default async function LangLayout({ children, params }: Props) {
  const { lang: raw } = await params;
  const lang: Lang = isLang(raw) ? raw : "en";
  const tr = t(lang);
  const currentYear = new Date().getFullYear();

  return (
    <html lang={htmlLang(lang)}>
      <body>
        <div className="layout">
          <header className="header">
            <div className="header-inner">
              <Link href={`/`} className="logo">
                Sharmar
              </Link>

              <nav className="nav">
                <HeaderTopNav
                  lang={lang}
                  labels={{
                    rent: tr.nav.rent,
                    sale: tr.nav.sale,
                    motor: tr.nav.motor,
                    sail: tr.nav.sail,
                    catamaran: lang === "ru" ? "Катамаран" : lang === "me" ? "Katamaran" : "Catamaran",
                    superyacht: lang === "ru" ? "Суперяхта" : lang === "me" ? "Super jahta" : "Super yacht",
                    soon: lang === "ru" ? "Скоро" : lang === "me" ? "Uskoro" : "Soon",
                  }}
                />

                <div data-testid="header-marina-filter">
                  <Suspense fallback={null}>
                    <HeaderMarinaFilter lang={lang} />
                  </Suspense>
                </div>

                <LanguageSwitcher lang={lang} />
              </nav>
            </div>
          </header>

          <main className="main">{children}</main>

          <footer className="footer">
            <div className="footer-inner">
              <span>© {currentYear} Sharmar Boats</span>

              <nav className="footer-links" aria-label="Footer">
                <Link href={`/${lang}/how-it-works`}>
                  {lang === "ru" ? "Как это работает" : lang === "me" ? "Kako funkcioniše" : "How it works"}
                </Link>
                <Link href={`/${lang}/cancellation-policy`}>
                  {lang === "ru" ? "Отмена и возврат" : lang === "me" ? "Otkazivanje i povraćaj" : "Cancellation policy"}
                </Link>
                <Link href={`/${lang}/terms`}>
                  {lang === "ru" ? "Условия" : lang === "me" ? "Uslovi" : "Terms"}
                </Link>
                <Link href={`/${lang}/privacy`}>
                  {lang === "ru" ? "Конфиденциальность" : lang === "me" ? "Privatnost" : "Privacy"}
                </Link>
                <Link href={`/${lang}/support`}>
                  {lang === "ru" ? "Поддержка" : lang === "me" ? "Podrška" : "Support"}
                </Link>
              </nav>
            </div>
          </footer>
        </div>
      </body>
    </html>
  );
}
