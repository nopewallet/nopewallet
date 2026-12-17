import type { Metadata } from "next";
import { ThemeProvider } from "./components/theme-provider"
import { Geist, Geist_Mono } from "next/font/google";
import '@rainbow-me/rainbowkit/styles.css';
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Nope Wallet",
  description: "Keep your assets safe and under your full control with open-source all-browser-based wallet without any backend server",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
<head>

<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />

<link rel="icon" href="/favicon.ico" />

<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png"/>

<link rel="icon" type="image/png" sizes="192x192" href="/android-chrome-192x192.png"/>
<link rel="icon" type="image/png" sizes="512x512" href="/android-chrome-512x512.png"/>

<link rel="mask-icon" href="/safari-pinned-tab.svg" color="#5bbad5"/>

<link rel="manifest" href="/site.webmanifest"/>

</head>


      <body>
        <ThemeProvider
        attribute="class"
        defaultTheme="dark"
        enableSystem
        disableTransitionOnChange
        value={{
            light: "light",
            dark: "dark",
            system: "system"
          }}
      >
        {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
