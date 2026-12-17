"use client";

import { useEffect, useState, Suspense } from 'react';
import { SecureWallet } from "@/app/components/wallet/secureWallet";
import WalletPage from "@/app/components/wallet/WalletPage";
import { DarkModeToggle } from '@/app/components/dark-mode-toggle';
import { Button } from "@/components/ui/button";
import TickerSafeLogo from './components/TickerSafeLogo';
import { Download, GitBranch, Compass, FileTerminal, BitcoinIcon, LayersIcon, MessageSquareHeart, Code, Code2, CodeIcon, ArrowRight, ShieldCheck, Globe2, KeyRound, Sparkles, Github, Send } from "lucide-react";
import { Ubuntu, Changa_One, Roboto, Saira } from "next/font/google";
const ubuntu = Ubuntu({ subsets: ["latin"], weight: ["300", "400", "500", "700"] });
const changaOne = Changa_One({ subsets: ["latin"], weight: "400" });
const roboto = Roboto({ subsets: ["latin"], weight: ["300", "400", "500", "700"] });
const saira = Saira({ subsets: ["latin"], weight: ["300", "400", "500", "700"] });

export default function Home() {
  const [mounted, setMounted] = useState(false);
  const [showIntro, setShowIntro] = useState(true);
  const [hasWallet, setHasWallet] = useState<boolean | null>(null);
  const [mode, setMode] = useState<"unlock" | "create" | "dashboard">("unlock");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [unlockedMnemonic, setUnlockedMnemonic] = useState<string | null>(null);

  // Detect wallet existence on load
  useEffect(() => {
    (async () => {
      const exists = await SecureWallet.hasMnemonic();
      setHasWallet(exists);
      setMode(exists ? "unlock" : "create");
    })();
  }, []);

  //Detect localStorage.setItem("showIntro", "false");
  useEffect(() => {
    const showIntroValue = localStorage.getItem("showIntro");
    if (showIntroValue === "false") {
      setShowIntro(false);
    }
  }, []);

  if (mode === "dashboard" && unlockedMnemonic) {
    return <WalletPage mnemonic={unlockedMnemonic} />;
  }

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    //enter skeleton loader here
    return <div className="invisible">Loading...</div>;
  }

  return (
    <Suspense fallback={<div>Loading...</div>}>
      <div className={`min-h-screen font-body ${showIntro ? "wallet-home" : ""}`}>
        {showIntro ? (
          <>
            <header id="header" className="wallet-home-nav w-full mx-auto flex justify-between items-center sticky top-0 z-20">
              <div className="flex items-center">
                <a href='/'>
                  <TickerSafeLogo
                    size={60}
                    className="hidden md:block text-lg font-bold text-primary"
                    showText={true}
                    colorClass='text-white'
                  />
                  <TickerSafeLogo
                    size={30}
                    className="md:hidden text-lg font-bold text-primary"
                    showText={false}
                    leftPad={-5}
                    letterSpacing={-2}
                    colorClass='text-white'
                  />
                </a>
              </div>
              <div className="wallet-home-nav-links flex items-center gap-2 ml-auto">
                <a href="https://github.com/nopewallet/nopewallet" target="_blank" rel="noopener noreferrer">
                  <Github size={17} /> GitHub
                </a>
                <a href="https://discord.gg/bDH5EHZp" target="_blank" rel="noopener noreferrer">
                  Community
                </a>
                <DarkModeToggle />
              </div>
            </header>
            <div className="wallet-home-hero">
              <div className="wallet-home-orb wallet-home-orb-one" />
              <div className="wallet-home-orb wallet-home-orb-two" />
              <div className="wallet-home-hero-copy">
                <div className="wallet-home-badge">
                  <ShieldCheck size={14} />
                  Open source · Self-custody · Post-quantum ready
                </div>
                <h1>
                  Your crypto.
                  <span>Your control.</span>
                  Everywhere.
                </h1>
                <p>
                  A secure, open-source multi-chain wallet that runs entirely in your browser.
                  Your keys remain encrypted on your device, with native Algorand support and
                  XMSS-based post-quantum protection for QRL.
                </p>
                <div className="wallet-home-actions">
                  <button onClick={() => setShowIntro(false)} className="wallet-home-primary">
                    {hasWallet ? "Unlock your wallet" : "Create your wallet"}
                    <ArrowRight size={18} />
                  </button>
                  <a
                    href="https://github.com/nopewallet/nopewallet"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="wallet-home-secondary"
                  >
                    <Github size={18} /> Explore the code
                  </a>
                </div>
                <div className="wallet-home-proof">
                  <span><KeyRound size={15} /> Private keys stay local</span>
                  <span><Globe2 size={15} /> 10 supported networks</span>
                  <span><ShieldCheck size={15} /> Post-quantum QRL</span>
                </div>
              </div>
              <div className="wallet-home-product" aria-hidden="true">
                <div className="wallet-home-app-preview">
                  <div className="wallet-home-preview-top">
                    <TickerSafeLogo showText={false} size={34} colorClass="text-white" />
                    <span className="wallet-home-preview-pill">Account 1</span>
                  </div>
                  <p>Portfolio balance</p>
                  <strong>$24,860.42</strong>
                  <div className="wallet-home-chart">
                    <svg viewBox="0 0 520 150" preserveAspectRatio="none">
                      <defs>
                        <linearGradient id="homeChartFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#53dfbb" stopOpacity=".35" />
                          <stop offset="100%" stopColor="#53dfbb" stopOpacity="0" />
                        </linearGradient>
                      </defs>
                      <path d="M0 126 C55 118 66 78 118 90 S190 126 238 67 S315 78 356 43 S430 70 520 14 L520 150 L0 150Z" fill="url(#homeChartFill)" />
                      <path d="M0 126 C55 118 66 78 118 90 S190 126 238 67 S315 78 356 43 S430 70 520 14" fill="none" stroke="#53dfbb" strokeWidth="4" />
                    </svg>
                  </div>
                  <div className="wallet-home-assets">
                    {[
                      ["/cryptos/bitcoin-btc-logo.svg", "Bitcoin", "$14,240.80"],
                      ["/cryptos/ethereum-eth-logo.svg", "Ethereum", "$7,184.22"],
                      ["/cryptos/solana-sol-logo.svg", "Solana", "$3,435.40"],
                      ["/cryptos/algorand-algo-logo.svg", "Algorand", "$1,240.16"],
                      ["/cryptos/qrl-logo.svg", "QRL", "$642.31"],
                    ].map(([icon, name, value]) => (
                      <div key={name}>
                        <img src={icon} alt="" />
                        <span>{name}</span>
                        <b>{value}</b>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
            {/* Features Section */}
            <section className="wallet-home-section wallet-home-features">
              <div className="wallet-home-section-heading">
                <span className="wallet-home-kicker">Built for ownership</span>
                <h2>Security without the complexity</h2>
                <p>Everything a modern wallet needs, without accounts, custody, or hidden infrastructure.</p>
              </div>
              <div className="wallet-home-feature-grid">
                  <article className="wallet-home-feature-card wallet-home-feature-large">
                    <div className="wallet-home-feature-icon"><FileTerminal size={24} /></div>
                    <span className="wallet-home-feature-number">01</span>
                    <h3>Open source by design</h3>
                    <p>
                      The entire codebase is open for review. Ensure transparency
                      and security by inspecting how your assets are managed inside the wallet. You can run your own instance too.
                    </p>
                  </article>
                  <article className="wallet-home-feature-card">
                    <div className="wallet-home-feature-icon"><Compass size={24} /></div>
                    <span className="wallet-home-feature-number">02</span>
                    <h3>All in your browser</h3>
                    <p>
                      The wallet runs entirely in your browser and no data goes to any server.
                      Your private keys and assets remain under your full control at all times,
                      encrypted on your device with password. They never leave your browser.
                    </p>
                  </article>
                  <article className="wallet-home-feature-card">
                    <div className="wallet-home-feature-icon"><Code2 size={24} /></div>
                    <span className="wallet-home-feature-number">03</span>
                    <h3>Self-host or customize</h3>
                    <p>
                      You can easily run the wallet from your own server or locally.
                      The code base is NextJS with Shadcn UI components, making it easy to deploy and customize.
                      The backend server is inside the codebase if you want to run your own.
                    </p>
                  </article>
              </div>
            </section>

            <section className="wallet-home-section wallet-home-features">
              <div className="wallet-home-section-heading">
                <span className="wallet-home-kicker">Network capabilities</span>
                <h2>Post Quantum Ready</h2>
                <p>Algorand and QRL are supported as first-class self-custodial networks.</p>
              </div>
              <div className="wallet-home-feature-grid">
                <article className="wallet-home-feature-card wallet-home-feature-large">
                  <div className="wallet-home-feature-icon">
                    <img src="/cryptos/algorand-algo-logo.svg" alt="" className="h-6 w-6" />
                  </div>
                  <span className="wallet-home-feature-number">ALGO</span>
                  <h3>Algorand support</h3>
                  <p>
                    Derive an Algorand address, view live balances and portfolio value,
                    receive funds, and sign payments locally with the network&apos;s
                    Ed25519 account model.
                  </p>
                </article>
                <article className="wallet-home-feature-card">
                  <div className="wallet-home-feature-icon">
                    <img src="/cryptos/qrl-logo.svg" alt="" className="h-6 w-6" />
                  </div>
                  <span className="wallet-home-feature-number">QRL</span>
                  <h3>Quantum Resistant Ledger</h3>
                  <p>
                    Independent QRL recovery material, XMSS signing, encrypted
                    OTS-state tracking, live balances, receive addresses, and safe
                    transaction broadcasting are handled inside NopeWallet.
                  </p>
                </article>
                <article className="wallet-home-feature-card">
                  <div className="wallet-home-feature-icon"><ShieldCheck size={24} /></div>
                  <span className="wallet-home-feature-number">PQC</span>
                  <h3>Post-quantum security</h3>
                  <p>
                    QRL uses hash-based XMSS signatures. NopeWallet reserves every
                    one-time signature index before signing, so a used key is never
                    reused after an uncertain or failed attempt.
                  </p>
                </article>
              </div>
            </section>

            {/* Why we built Nopewallet Section */}
            <section className="wallet-home-section wallet-home-story">
              <div className="wallet-home-story-copy">
                <span className="wallet-home-kicker">Why NopeWallet exists</span>
                <h2>A wallet that is easy to trust—and easy to integrate.</h2>
                <p>
                      We are working on <a href="https://paynope.com" target="_blank" rel="noopener noreferrer" className="text-blue-300">Paynope</a>, a crypto payment gateway, and found it challenging to find a simple, secure, and open-source web wallet that we could easily integrate into our platform.
                      Most existing wallets were either too complex, had backend dependencies, or lacked transparency.
                      This motivated us to create Nopewallet, a wallet that meets our needs and can be used by others as well. We
                      have open-sourced the project to contribute to the community and promote secure, user-controlled asset management.
                </p>
                <a href="https://github.com/nopewallet/nopewallet" target="_blank" rel="noopener noreferrer" className="wallet-home-text-link">
                  Review the project <ArrowRight size={16} />
                </a>
              </div>
              <div className="wallet-home-story-visual">
                <div><Sparkles size={20} /><strong>Simple integration</strong><span>One focused provider API</span></div>
                <div><ShieldCheck size={20} /><strong>Local encryption</strong><span>Passwords never leave the browser</span></div>
                <div><Globe2 size={20} /><strong>Multi-chain</strong><span>One interface for your networks</span></div>
              </div>
            </section>

            {/* How It Works Section */}
            <section className="wallet-home-section wallet-home-how">
              <div className="wallet-home-section-heading">
                <span className="wallet-home-kicker">Three simple steps</span>
                <h2>From zero to self-custody</h2>
              </div>
              <div className="wallet-home-steps">
                  <article>
                    <span>01</span>
                    <h3>Create or import</h3>
                    <p>
                      Create a new wallet or import an existing one using your
                      mnemonic phrase. Your private keys are securely stored and
                      encrypted within your browser. You need to enter your password
                      and it is used to decrypt your keys locally whenever you want to use them.
                    </p>
                  </article>
                  <article>
                    <span>02</span>
                    <h3>Protect your phrase</h3>
                    <p>
                      Write down your seed phrases carefully and store them in a secure place. These seeds are crucial for recovering your wallet and accessing your assets.
                      We cannot recover your wallet if you lose your seeds. Write them on a piece of paper and store it somewhere safe. Do not store them digitally to avoid hacking risks.
                    </p>
                  </article>
                  <article>
                    <span>03</span>
                    <h3>Own your assets</h3>
                    <p>
                      View your assets and manage them securely within the application. Initiate transactions,
                      sign messages, and interact with supported blockchains directly from your browser.
                      All operations are performed locally, ensuring your private keys remain secure.
                    </p>
                  </article>
              </div>
            </section>
            {/* CTA / Micro-Payment Section */}
            <section className="wallet-home-community w-full flex justify-center py-20">
              <div className="w-full flex flex-col md:flex-row justify-center items-center gap-8">
                {/* Product Hunt Badge */}
                <div className="wallet-home-community-card">
                  <a
                    href="https://www.producthunt.com/products/nopewallet?embed=true&utm_source=badge-featured&utm_medium=badge&utm_source=badge-nopewallet"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex justify-center"
                  >
                    <img
                      src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1039442&theme=light&t=1763445821880"
                      alt="Nopewallet - A&#0032;Simple&#0044;&#0032;Secure&#0044;&#0032;Open&#0045;Source&#0032;Multi&#0045;Chain&#0032;Web&#0032;Wallet | Product Hunt"
                      style={{ width: 250, height: 54 }}
                      width={250}
                      height={54}
                      className="dark:hidden"
                    />
                    <img
                      src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1039442&theme=dark&t=1763445821880"
                      alt="Nopewallet - A&#0032;Simple&#0044;&#0032;Secure&#0044;&#0032;Open&#0045;Source&#0032;Multi&#0045;Chain&#0032;Web&#0032;Wallet | Product Hunt"
                      style={{ width: 250, height: 54 }}
                      width={250}
                      height={54}
                      className="hidden dark:block"
                    />
                  </a>
                </div>


                {/* GitHub Star Badge */}
                <div className="wallet-home-community-card">
                  <a
                    href="https://github.com/nopewallet/nopewallet"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex justify-center"
                  >
                    <img
                      src="https://img.shields.io/github/stars/nopewallet/nopewallet?style=social"
                      alt="GitHub stars"
                      style={{ width: 180, height: 40 }}
                      width={180}
                      height={40}
                      className="dark:hidden"
                    />
                    <img
                      src="https://img.shields.io/github/stars/nopewallet/nopewallet?style=social&labelColor=22272e&color=2ea44f"
                      alt="GitHub stars"
                      style={{ width: 180, height: 40 }}
                      width={180}
                      height={40}
                      className="hidden dark:block"
                    />
                  </a>
                  <span className="mt-2 text-gray-700 dark:text-gray-200 text-sm">
                    Star us on GitHub!
                  </span>
                </div>
                {/* Telegram Channel Badge */}
                <div className="wallet-home-community-card">
                  <a
                    href="https://t.me/nope_wallet"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex flex-col items-center"
                  >
                    <img
                      src="https://cdn.jsdelivr.net/gh/simple-icons/simple-icons/icons/telegram.svg"
                      alt="Join our Telegram"
                      style={{ width: 40, height: 40, marginBottom: 8, filter: "invert(40%) sepia(80%) saturate(500%) hue-rotate(180deg)" }}
                      width={40}
                      height={40}
                    />
                    <span className="text-blue-600 dark:text-blue-300 text-lg font-semibold text-center">
                      Join our Telegram
                    </span>
                  </a>
                </div>
              </div>

            </section>


            {/* Footer */}
            <footer className="wallet-home-footer text-sm flex flex-col md:flex-row justify-center items-center">
              <div className="flex flex-col items-center justify-center w-full">
                <div className="flex flex-row items-center justify-center gap-2 mb-2">
                  <DarkModeToggle />
                  <span title="Documentation">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="border-none shadow-none focus:ring-0 focus:outline-none cursor-pointer"
                      onClick={() => window.open('https://github.com/nopewallet/nopewallet', '_blank')}
                    >
                      <LayersIcon size={22} />
                    </Button>
                  </span>
                  <span title="Downloads">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="border-none shadow-none focus:ring-0 focus:outline-none cursor-pointer"
                      onClick={() => window.open('https://github.com/nopewallet/nopewallet', '_blank')}
                    >
                      <Download size={22} />
                    </Button>
                  </span>
                  <span title="GitHub Repository">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="border-none shadow-none focus:ring-0 focus:outline-none cursor-pointer"
                      onClick={() => window.open('https://github.com/nopewallet/nopewallet', '_blank')}
                    >
                      <GitBranch size={22} />
                    </Button>
                  </span>
                  <span title="Reviews and Feedback">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="border-none shadow-none focus:ring-0 focus:outline-none cursor-pointer"
                      onClick={() => window.open('https://www.producthunt.com/p/self-promotion/introducing-nope-wallet-a-privacy-first-multi-chain-wallet-you-can-read-fork-and-trust', '_blank')}
                    >
                      <MessageSquareHeart size={22} />
                    </Button>
                  </span>
                  <span title="Discord">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="border-none shadow-none focus:ring-0 focus:outline-none cursor-pointer"
                      onClick={() => window.open('https://discord.gg/bDH5EHZp', '_blank')}
                    >
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
                        <path fill="currentColor" d="M20.317 4.369A19.791 19.791 0 0 0 16.885 3.3a.07.07 0 0 0-.073.035c-.321.566-.677 1.304-.926 1.89a18.524 18.524 0 0 0-5.772 0 12.51 12.51 0 0 0-.938-1.89.07.07 0 0 0-.073-.035c-1.43.327-2.797.81-4.115 1.47a.064.064 0 0 0-.03.027C.533 8.159-.32 11.749.099 15.284a.08.08 0 0 0 .028.056c1.732 1.277 3.415 2.052 5.077 2.568a.07.07 0 0 0 .076-.027c.391-.537.74-1.1 1.045-1.684a.07.07 0 0 0-.038-.098c-.552-.21-1.077-.462-1.584-.748a.07.07 0 0 1-.007-.117c.106-.08.213-.163.316-.246a.07.07 0 0 1 .073-.01c3.33 1.52 6.927 1.52 10.223 0a.07.07 0 0 1 .074.009c.104.083.21.166.317.247a.07.07 0 0 1-.006.117c-.507.286-1.032.538-1.584.748a.07.07 0 0 0-.038.098c.305.584.654 1.147 1.045 1.684a.07.07 0 0 0 .076.027c1.67-.516 3.354-1.291 5.077-2.568a.07.07 0 0 0 .028-.055c.417-3.451-.7-7.024-3.549-10.888a.061.061 0 0 0-.03-.028zM8.02 14.331c-.978 0-1.78-.892-1.78-1.988 0-1.096.788-1.988 1.78-1.988 1 0 1.8.9 1.78 1.988 0 1.096-.788 1.988-1.78 1.988zm7.96 0c-.978 0-1.78-.892-1.78-1.988 0-1.096.788-1.988 1.78-1.988 1 0 1.8.9 1.78 1.988 0 1.096-.78 1.988-1.78 1.988z"/>
                      </svg>
                    </Button>
                  </span>
                </div>
                <div className="flex flex-col items-center justify-center rounded-lg p-2">
                  <p className="text-[13px] text-center">
                    &copy; 2025 Copyright.{" "}
                    <a
                      href="https://paynope.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-blue-300"
                    >
                      Paynope Crypto Gateway
                    </a>
                    . All rights reserved.
                  </p>
                </div>
              </div>
            </footer>
          </>

        ) : (

          <WalletPage mnemonic={unlockedMnemonic || ""} />

        )}
      </div>
    </Suspense>
  );
}
