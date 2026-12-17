import React, { useRef } from 'react';
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SecureWallet } from "./secureWallet";
import { Loader2 } from "lucide-react";

const LOCAL_STORAGE_EXPORT_FILENAME = 'wallet-backup.json';
const BACKUP_HISTORY_KEY = 'nopewallet:backup-history';

type BackupHistoryEntry = {
  createdAt: string;
  accountCount: number;
};

function readBackupHistory(): BackupHistoryEntry[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(BACKUP_HISTORY_KEY) || "[]");
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is BackupHistoryEntry =>
        Boolean(entry) &&
        typeof entry.createdAt === "string" &&
        typeof entry.accountCount === "number",
      ).slice(0, 5)
      : [];
  } catch {
    return [];
  }
}

async function exportLocalStorage(
  password: string,
  exportVersion: 2 | 3,
): Promise<void> {
  const json = await SecureWallet.exportBackup(password, exportVersion);
  const parsed = JSON.parse(json) as Record<string, string>;
  const accountCount = Object.keys(parsed).filter(
    key => key.startsWith("encryptedMnemonic:") &&
      key !== "encryptedMnemonic:index",
  ).length;
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href = url;
  a.download = LOCAL_STORAGE_EXPORT_FILENAME;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
  const history = [
    { createdAt: new Date().toISOString(), accountCount },
    ...readBackupHistory(),
  ].slice(0, 5);
  localStorage.setItem(BACKUP_HISTORY_KEY, JSON.stringify(history));
}

const BackupEncrypt: React.FC<{
  showExport?: boolean;
  currentPassword?: string;
  onImported?: () => void | Promise<void>;
}> = ({ showExport = true, currentPassword, onImported }) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importStatus, setImportStatus] = React.useState<string | null>(null);
  const [password, setPassword] = React.useState("");
  const [importing, setImporting] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);
  const [exportV2, setExportV2] = React.useState(false);
  const [backupHistory, setBackupHistory] = React.useState<BackupHistoryEntry[]>([]);

  React.useEffect(() => {
    setBackupHistory(readBackupHistory());
  }, []);

  const handleImportClick = () => {
    if (!password.trim()) {
      setImportStatus("Enter the password used by the backup before selecting the file.");
      return;
    }
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    try {
      const contents = await file.text();
      if (!contents.trim()) throw new Error("The selected backup file is empty.");
      const summary = await SecureWallet.importBackup(
        contents,
        password,
        currentPassword || password,
      );
      const skippedText = summary.skipped
        ? ` ${summary.skipped} existing wallet account(s) skipped.`
        : "";
      setImportStatus(
        `Import successful: ${summary.imported} wallet account(s) imported in the current format.${skippedText}`,
      );
      setPassword("");
      await onImported?.();
    } catch (err) {
      setImportStatus(
        `Import failed: ${err instanceof Error ? err.message : "Failed to import backup"}`,
      );
    } finally {
      setImporting(false);
      e.target.value = "";
    }
  };

  return (
    <div>
      {showExport && (
        <>
          <div className="mb-2 flex items-center justify-between gap-3">
            <h2 className="text-sm font-medium">Export Encrypted Wallet Backup</h2>
            <span className="rounded-full border border-gray-300 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-gray-500 dark:border-gray-700 dark:text-gray-400">
              Nopewallet · v3
            </span>
          </div>
          <p className='text-[10px] mb-2'>
            The backup contains only encrypted wallet records and account metadata, not WebAuthn credentials.
            Restore it on another browser and unlock with the same wallet password.<br className='hidden md:block'/>
            If you forget the encryption password, the backup cannot be recovered.
          </p>
          <Button type="button" onClick={async () => {
            setExporting(true);
            try {
              await exportLocalStorage(
                currentPassword || "",
                exportV2 ? 2 : 3,
              );
              setImportStatus(
                exportV2
                  ? "Export successful. A v2-compatible encrypted backup was downloaded."
                  : "Export successful. A v3 envelope-encrypted backup was downloaded.",
              );
              setBackupHistory(readBackupHistory());
            } catch (error) {
              setImportStatus(
                error instanceof Error ? error.message : "Unable to export wallet backup.",
              );
            } finally {
              setExporting(false);
            }
          }} disabled={exporting}>
            {exporting
              ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Preparing backup...</>
              : "Export Browser Backup"}
          </Button>
          <label className="mt-3 flex items-start gap-2 text-xs text-gray-600 dark:text-gray-300">
            <input
              type="checkbox"
              checked={exportV2}
              onChange={event => setExportV2(event.target.checked)}
              className="mt-0.5"
              disabled={exporting}
            />
            <span>
              Export a v2-compatible backup for older installed versions.
              New backups use v3 envelope encryption by default.
            </span>
          </label>
          <div className="mt-3 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
            <p className="font-medium">Keep an offline copy of every recovery phrase.</p>
            <p className="mt-1 text-gray-600 dark:text-gray-300">
              A JSON backup still depends on its password. Write each seed phrase on paper
              and store it safely in case this backup or password is lost.
            </p>
          </div>
          <div className="mt-3">
            <h3 className="text-sm font-medium">Recent backups</h3>
            {backupHistory.length ? (
              <ul className="mt-1 space-y-1 text-xs text-gray-500 dark:text-gray-400">
                {backupHistory.map(entry => (
                  <li key={entry.createdAt}>
                    {new Date(entry.createdAt).toLocaleString()} — {entry.accountCount}
                    {entry.accountCount === 1 ? " account" : " accounts"}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                No backup has been downloaded from this browser yet.
              </p>
            )}
          </div>
          <hr className="my-4" />
        </>
      )}
      <h3 className='text-sm mt-5 mb-2'>Import Browser LocalStorage (Restore)</h3>
      <p className='text-[10px] mb-2'>
        Restore encrypted wallet records from a current-format backup file.
      </p>
      <Input
        type="password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        placeholder="Backup wallet password"
        className="mb-2 border-gray-700"
        autoComplete="current-password"
      />
      <Button
        type="button"
        onClick={handleImportClick}
        disabled={importing || !password.trim()}
      >
        {importing ? "Importing..." : "Import Browser Backup"}
      </Button>
      <input
        type="file"
        accept="application/json"
        className="hidden"
        ref={fileInputRef}
        onChange={handleFileChange}
      />
      {importStatus && (
        <div className={`mt-2 ${importStatus.includes('successful') ? 'text-green-600' : 'text-red-600'}`}>
          {importStatus}
        </div>
      )}
    </div>
  );
};

export default BackupEncrypt;
