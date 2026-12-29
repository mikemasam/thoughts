import { useState } from "react";

const PLATFORMS = [
  { os: "Linux", icon: "🐧", pkg: "thoughts-linux-x86_64.tar.gz", size: "8.2 MB", soon: false },
  { os: "WSL", icon: "🪟", pkg: "thoughts-linux-x86_64.tar.gz (run inside WSL)", size: "8.2 MB", soon: false },
  { os: "macOS", icon: "🍎", pkg: "thoughts-darwin-universal.dmg", size: "9.7 MB", soon: true },
];

const FEATURES = [
  { icon: "🌐", title: "100% Browser-Based", text: "Runs as a lightweight server on your machine. Open your browser, log in to your workspace and manage everything — no fat client to install." },
  { icon: "🖥️", title: "Local & Remote Servers", text: "Register as many connections as you like — localhost or across your network. Browse the full server → database → schema → table tree." },
  { icon: "🔐", title: "Secure Access Accounts", text: "Connection credentials are encrypted behind user-specific workspace profiles. Your secrets stay yours." },
  { icon: "📝", title: "Unified SQL Worksheet", text: "A modern tabbed SQL editor with syntax highlighting and smart completion. Run everything, a selection, or just the current statement." },
  { icon: "📊", title: "Editable Results Grid", text: "Edit cells, add, duplicate and delete rows — then review the generated SQL before saving. Nothing changes without your approval." },
  { icon: "🕰️", title: "Query Tracing & Sessions", text: "Every query and tab is traced. Sessions auto-save and are restored when you come back — pick up right where you left off." },
  { icon: "🐘", title: "PostgreSQL & MySQL", text: "First-class support for PostgreSQL and MySQL. Connect, browse, query and edit." },
  { icon: "💾", title: "SQLite — Coming Soon", text: "Zero-config local file databases are on the roadmap. Stay tuned!" },
  { icon: "⚡", title: "One Single Binary", text: "No dependencies, no installer, no runtime. Download, run, done." },
];

const STEPS = [
  { n: "1", text: "Download thoughts for your platform below" },
  { n: "2", text: "Run it on your favorite port" },
  { n: "3", text: "Open http://localhost:5656 in your browser and create your workspace account" },
  { n: "4", text: "Add your first connection and start administering!" },
];

const ROADMAP = [
  { icon: "🤖", title: "AI Assistant", text: "Describe what you need in plain English and let AI write, explain and optimize your SQL. The next giant leap for thoughts — currently in the lab!", big: true },
  { icon: "💾", title: "SQLite Support", text: "Connect to local SQLite file databases. Zero config, zero server." },
  { icon: "📤", title: "CSV / Data Export", text: "Export result grids to CSV and stream large datasets straight from the server." },
  { icon: "⭐", title: "Saved Queries", text: "Bookmark your favorite queries and reuse them across sessions." },
];

const REQUIREMENTS = [
  ["Operating System", "Linux x86_64 (WSL2 works great)"],
  ["Memory", "128 MB RAM free (yes, really)"],
  ["Disk Space", "50 MB"],
  ["Network", "TCP port 5656 (configurable)"],
  ["Browser", "Any modern browser — Chrome, Firefox, Edge, Safari"],
  ["Databases", "PostgreSQL 10+, MySQL 5.7+ / MariaDB 10+"],
];

export default function App() {
  const [os, setOs] = useState("Linux");
  const active = PLATFORMS.find((p) => p.os === os)!;
  return (
    <div className="min-h-screen bg-[#008080] p-3 font-tahoma text-[13px] text-black">
      <div className="max-w-4xl mx-auto">
        {/* Hero */}
        <div className="bevel-out bg-gradient-to-b from-[#000080] to-[#1084d0] p-4 text-center">
          <h1 className="text-white text-3xl font-bold tracking-wide drop-shadow-[2px_2px_0_#000]">
            🗄️ thoughts
          </h1>
          <p className="text-[#ffff00] font-bold mt-2">
            Workspace for database administrators.
          </p>
          <p className="text-white mt-1">
            One lightweight server. One port (5656 by default). Manage your PostgreSQL &amp; MySQL databases
            from a modern, tabbed SQL workspace — right in your browser.
          </p>
          <div className="mt-3 flex justify-center gap-2 flex-wrap">
            <a href="#download" className="bevel-out bg-[#c0c0c0] px-4 py-1 font-bold active:bevel-in">
              ⬇ DOWNLOAD NOW — FREE!
            </a>
            <a href="#install" className="bevel-out bg-[#c0c0c0] px-4 py-1 font-bold active:bevel-in">
              📖 Quick Start
            </a>
          </div>
        </div>

        {/* Badges */}
        <div className="mt-2 flex justify-center gap-2 flex-wrap">
            <span className="bevel-out bg-[#c0c0c0] px-2 py-[2px] text-[11px] font-bold">✔ PostgreSQL</span>
            <span className="bevel-out bg-[#c0c0c0] px-2 py-[2px] text-[11px] font-bold">✔ MySQL</span>
            <span className="bevel-out bg-[#c0c0c0] px-2 py-[2px] text-[11px] font-bold">⏳ SQLite coming soon</span>
            <span className="bevel-out bg-[#c0c0c0] px-2 py-[2px] text-[11px] font-bold">✔ Linux / WSL</span>
            <span className="bevel-out bg-[#c0c0c0] px-2 py-[2px] text-[11px] font-bold">⏳ macOS coming soon</span>
        </div>

        {/* Features */}
        <fieldset className="bevel-out bg-[#c0c0c0] mt-3 px-3 pb-3">
          <legend className="font-bold px-1">★ Why thoughts? ★</legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {FEATURES.map((f) => (
              <div key={f.title} className="bevel-in bg-white p-2">
                <div className="font-bold">
                  {f.icon} {f.title}
                </div>
                <div className="text-[12px] mt-1">{f.text}</div>
              </div>
            ))}
          </div>
        </fieldset>

        {/* Download */}
        <fieldset id="download" className="bevel-out bg-[#c0c0c0] mt-3 px-3 pb-3">
          <legend className="font-bold px-1">⬇ Download v0.1.0 — FREE &amp; open source!</legend>
          <div className="flex gap-1 flex-wrap mb-2">
            {PLATFORMS.map((p) => (
              <button
                key={p.os}
                onClick={() => setOs(p.os)}
                className={`bevel-out px-3 py-1 font-bold active:bevel-in ${os === p.os ? "bg-[#000080] text-white" : "bg-[#c0c0c0]"}`}
              >
                {p.icon} {p.os}
                {p.soon && <span className="ml-1 text-[10px] text-[#ffff00]">(soon!)</span>}
              </button>
            ))}
          </div>
          <div className="bevel-in bg-white p-2 flex items-center justify-between flex-wrap gap-2">
            <div>
              <div className="font-bold">📦 {active.pkg}</div>
              <div className="text-[11px] text-gray-700">
                Version 0.1.0 — {active.size} — MD5: 4f2a...c0de
              </div>
            </div>
            <button className="bevel-out bg-[#c0c0c0] px-4 py-1 font-bold active:bevel-in" disabled={active.soon}>
              {active.soon ? "⏳ Coming Soon" : `⬇ Download (${active.os})`}
            </button>
          </div>
          <p className="text-[11px] mt-1">⚠ Mirror 2 (Europe) may be slow during peak hours. Try Mirror 1 first!</p>
        </fieldset>

        {/* Quick start */}
        <fieldset id="install" className="bevel-out bg-[#c0c0c0] mt-3 px-3 pb-3">
          <legend className="font-bold px-1">🚀 Quick Start in 4 easy steps</legend>
          <ol className="space-y-1">
            {STEPS.map((s) => (
              <li key={s.n} className="flex gap-2 items-start">
                <span className="bevel-out bg-[#c0c0c0] w-5 h-5 shrink-0 flex items-center justify-center font-bold">
                  {s.n}
                </span>
                    <span>
                      {s.n === "2" ? (
                        <>
                          Run: <code className="bg-black text-[#00ff00] px-1 font-mono">thoughts --port 8080</code>
                        </>
                      ) : (
                        s.text
                      )}
                    </span>
              </li>
            ))}
          </ol>
        </fieldset>

        {/* System requirements */}
        <fieldset className="bevel-out bg-[#c0c0c0] mt-3 px-3 pb-3">
          <legend className="font-bold px-1">🖥️ System Requirements</legend>
          <table className="w-full text-[12px]">
            <tbody>
              {REQUIREMENTS.map(([k, v], i) => (
                <tr key={k} className={i % 2 ? "bg-[#e8e8f8]" : ""}>
                  <td className="px-2 py-[2px] font-bold whitespace-nowrap align-top">{k}:</td>
                  <td className="px-2 py-[2px]">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </fieldset>

        {/* Roadmap */}
        <fieldset className="bevel-out bg-[#c0c0c0] mt-3 px-3 pb-3">
          <legend className="font-bold px-1">🗺️ On The Roadmap</legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {ROADMAP.map((r) => (
              <div
                key={r.title}
                className={`bevel-in p-2 ${r.big ? "bg-[#ffffcc] sm:col-span-2" : "bg-white"}`}
              >
                <div className="font-bold">
                  {r.icon} {r.title}
                  {r.big && <span className="ml-1 text-[10px] bevel-out bg-[#ff0000] text-white px-1">NEW!</span>}
                </div>
                <div className="text-[12px] mt-1">{r.text}</div>
              </div>
            ))}
          </div>
        </fieldset>

        {/* Footer */}
        <div className="mt-4 mb-2 text-center text-white">
          <div className="marquee bg-black py-1 mb-2">
              <span className="text-[#ffff00] font-bold">
              ★ v0.1.0 is out! Tabbed SQL worksheet, editable result grids &amp; auto-saved sessions ★ COMING SOON: AI-powered SQL — you read that right ★ Tell your DBA!
            </span>
          </div>
          <p className="text-[11px]">
            © 2026 masam technologies —{" "}
            <a href="https://github.com/mikemasam/thoughts" className="underline">github.com/mikemasam/thoughts</a>
          </p>
          <div className="mt-2 flex justify-center gap-2">
            <span className="bevel-out bg-[#c0c0c0] px-1 text-black text-[10px] font-bold">HTML 4.01</span>
            <span className="bevel-out bg-[#c0c0c0] px-1 text-black text-[10px] font-bold">⚡ 56k friendly</span>
            <span className="bevel-out bg-[#c0c0c0] px-1 text-black text-[10px] font-bold">🚧 Under Construction 🚧</span>
          </div>
        </div>
      </div>
    </div>
  );
}
