"use client";

import React, { useCallback, useState } from "react";
import { Scanner, useDevices } from "@yudiel/react-qr-scanner";
import { Camera, CameraOff, ScanLine, X } from "lucide-react";
import { Button } from "@/components/ui/button";

interface WalletQRScannerProps {
  onAddressDetected: (address: string) => void;
  onSuccess?: () => void;
  onClose?: () => void;
}

function normalizeScannedAddress(value: string) {
  const trimmed = value.trim();
  try {
    const url = new URL(trimmed);
    const schemeMatch = url.pathname.match(/^(?:.*\/)?([^/]+)$/);
    if (schemeMatch?.[1]) return schemeMatch[1];
  } catch {
    // Plain addresses are expected.
  }
  return trimmed.replace(/^(bitcoin|ethereum|solana|tron):/i, "").split("?")[0];
}

const WalletQRScanner: React.FC<WalletQRScannerProps> = ({
  onAddressDetected,
  onSuccess,
  onClose,
}) => {
  const devices = useDevices();
  const [selectedDevice, setSelectedDevice] = useState<string>("");
  const [isPaused, setIsPaused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manualAddress, setManualAddress] = useState("");

  const acceptAddress = useCallback((rawValue: string) => {
    const address = normalizeScannedAddress(rawValue);
    if (!address) return;
    setIsPaused(true);
    setError(null);
    onAddressDetected(address);
    onSuccess?.();
  }, [onAddressDetected, onSuccess]);

  const handleScan = useCallback((codes: any[]) => {
    const rawValue = codes?.[0]?.rawValue;
    if (rawValue && !isPaused) acceptAddress(rawValue);
  }, [acceptAddress, isPaused]);

  const handleError = useCallback((err: any) => {
    setIsPaused(true);
    setError(
      err?.name === "NotAllowedError"
        ? "Camera access was blocked. Allow camera access in your browser settings or enter the address below."
        : err?.message || "The camera could not be started.",
    );
  }, []);

  return (
    <div
      className="wallet-scanner-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wallet-scanner-title"
    >
      <div className="wallet-scanner-modal">
        <div className="wallet-scanner-header">
          <div className="flex items-center gap-3">
            <div className="wallet-scanner-title-icon">
              <ScanLine size={19} />
            </div>
            <div>
              <h2 id="wallet-scanner-title">Scan recipient address</h2>
              <p>Position the QR code inside the frame</p>
            </div>
          </div>
          {onClose && (
            <button type="button" onClick={onClose} className="wallet-icon-button" aria-label="Close scanner">
              <X size={19} />
            </button>
          )}
        </div>

        <div className="wallet-scanner-stage">
          <Scanner
            onScan={handleScan}
            onError={handleError}
            paused={isPaused}
            constraints={{
              deviceId: selectedDevice || undefined,
              facingMode: "environment",
              aspectRatio: 1,
              width: { ideal: 1080 },
              height: { ideal: 1080 },
            }}
            components={{ onOff: false, torch: true, zoom: true, finder: false, tracker: undefined }}
            sound={false}
            classNames={{
              container: "wallet-scanner-video",
              video: "wallet-scanner-video-element",
            }}
          />
          <div className="wallet-scanner-shade" />
          <div className="wallet-scan-frame" aria-hidden="true">
            <span className="corner top-left" />
            <span className="corner top-right" />
            <span className="corner bottom-left" />
            <span className="corner bottom-right" />
            {!isPaused && <span className="scan-line" />}
          </div>
          {isPaused && !error && (
            <div className="wallet-scanner-paused">
              <CameraOff size={28} />
              <span>Camera paused</span>
            </div>
          )}
        </div>

        <div className="wallet-scanner-controls">
          <div className="wallet-scanner-device">
            <Camera size={15} />
            <select
              aria-label="Camera"
              value={selectedDevice}
              onChange={(event) => setSelectedDevice(event.target.value)}
            >
              <option value="">Default rear camera</option>
              {devices.map((device, index) => (
                <option key={device.deviceId} value={device.deviceId}>
                  {device.label || `Camera ${index + 1}`}
                </option>
              ))}
            </select>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setIsPaused(value => !value);
              setError(null);
            }}
          >
            {isPaused ? "Resume camera" : "Pause"}
          </Button>
        </div>

        {error && <div className="wallet-scanner-error" role="alert">{error}</div>}

        <form
          className="wallet-scanner-manual"
          onSubmit={(event) => {
            event.preventDefault();
            acceptAddress(manualAddress);
          }}
        >
          <label htmlFor="manual-address">Camera unavailable?</label>
          <div className="flex gap-2">
            <input
              id="manual-address"
              value={manualAddress}
              onChange={(event) => setManualAddress(event.target.value)}
              placeholder="Paste recipient address"
              autoComplete="off"
            />
            <Button type="submit" disabled={!manualAddress.trim()}>
              Use address
            </Button>
          </div>
        </form>

        <p className="wallet-scanner-help">
          Only scan an address shared by the intended recipient. Double-check the full address before sending.
        </p>
      </div>
    </div>
  );
};

export default WalletQRScanner;
