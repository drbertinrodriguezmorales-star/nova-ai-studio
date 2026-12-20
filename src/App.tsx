import React, { useEffect } from 'react';
import { ChatStudio } from '@/components/ChatStudio';
import { CodeStudio } from '@/components/CodeStudio';
import { DocsStudio } from '@/components/DocsStudio';
import { ModelsStudio } from '@/components/ModelsStudio';
import { SettingsStudio } from '@/components/SettingsStudio';
import { Sidebar } from '@/components/Sidebar';
import { VideoMarketingStudio } from '@/components/VideoMarketingStudio';
import { useStudioStore } from '@/store/useStudioStore';

export const App: React.FC = () => {
  const { section, bootstrap, setPullProgress, toast, clearToast } = useStudioStore();

  useEffect(() => {
    void bootstrap();
    const unsubPull = window.novaAPI?.llm.onPullProgress((progress) => {
      setPullProgress(progress);
    });
    return () => {
      unsubPull?.();
    };
  }, [bootstrap, setPullProgress]);

  const renderActiveStudio = () => {
    switch (section) {
      case 'video':
        return <VideoMarketingStudio />;
      case 'chat':
        return <ChatStudio />;
      case 'docs':
        return <DocsStudio />;
      case 'code':
        return <CodeStudio />;
      case 'models':
        return <ModelsStudio />;
      case 'settings':
        return <SettingsStudio />;
      default:
        return <VideoMarketingStudio />;
    }
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-nova-bg text-nova-text">
      <Sidebar />
      <main className="flex min-w-0 flex-1 overflow-hidden">{renderActiveStudio()}</main>

      {toast && (
        <div
          onClick={clearToast}
          className={`fixed bottom-5 right-5 z-50 max-w-md cursor-pointer rounded-xl border px-4 py-2.5 text-xs font-medium shadow-2xl backdrop-blur-md transition ${
            toast.tone === 'success'
              ? 'border-emerald-500/40 bg-emerald-950/95 text-emerald-200'
              : toast.tone === 'warning'
                ? 'border-amber-500/40 bg-amber-950/95 text-amber-200'
                : toast.tone === 'error'
                  ? 'border-rose-500/40 bg-rose-950/95 text-rose-200'
                  : 'border-nova-accent/40 bg-nova-elevated/95 text-white'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
};

export default App;
