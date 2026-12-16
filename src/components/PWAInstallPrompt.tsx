import { useEffect, useState } from 'react';

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
};

export function PWAInstallPrompt() {
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    setIsInstalled(standalone);
    setIsIOS(/iphone|ipad|ipod/i.test(navigator.userAgent));

    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setPromptEvent(null);
      setShowHelp(false);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = async () => {
    if (!promptEvent) {
      setShowHelp((value) => !value);
      return;
    }
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    if (choice.outcome === 'accepted') setIsInstalled(true);
    setPromptEvent(null);
  };

  if (isInstalled || dismissed) return null;
  if (!promptEvent && !isIOS && !showHelp) return null;

  return (
    <div className="fixed bottom-4 right-4 z-[100] w-[340px] max-w-[calc(100vw-2rem)]">
      <div className="rounded-2xl border border-[#78865A]/25 bg-[#fffdf5]/95 p-4 shadow-[0_12px_40px_rgba(22,48,35,.18)] backdrop-blur-xl">
        <div className="flex items-start gap-3">
          <img src="/serveflow-icon.svg" alt="" className="h-11 w-11 rounded-xl" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-[#173D2C]">Get ServeFlow on your device</p>
            <p className="mt-1 text-xs leading-relaxed text-[#657366]">Install the app for quick access from your home screen or desktop.</p>
          </div>
          <button type="button" onClick={() => setDismissed(true)} aria-label="Dismiss install prompt" className="text-lg leading-none text-[#718177]">×</button>
        </div>
        {showHelp && !promptEvent && (
          <p className="mt-3 rounded-xl bg-[#F1F0E5] p-3 text-xs leading-relaxed text-[#344b3b]">
            {isIOS
              ? 'In Safari, tap Share, then choose “Add to Home Screen”.'
              : 'Open your browser menu (⋮) and choose “Install app” or “Add to Home screen”.'}
          </p>
        )}
        <button type="button" onClick={install} className="mt-3 w-full rounded-xl bg-[#174D35] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#103c29]">
          {promptEvent ? 'Install ServeFlow' : 'How to install'}
        </button>
      </div>
    </div>
  );
}