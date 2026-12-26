import React, { useEffect, useState } from 'react';
import type { GameEvent } from '@gacha-calendar/shared';
import { DesktopLayout } from '@/components/desktop/DesktopLayout';
import { MobileLayout } from '@/components/mobile/MobileLayout';
import { EventDetailModal } from '@/components/shared/EventDetailModal';
import { ManualEventModal } from '@/components/shared/ManualEventModal';
import { ToastHost } from '@/components/shared/ToastHost';
import { AppProvider, useAppStore, type EnrichedEvent } from '@/stores/useAppStore';

function useIsMobileViewport(): boolean {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false,
  );

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    setIsMobile(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return isMobile;
}

const Shell: React.FC = () => {
  const isMobile = useIsMobileViewport();
  const { allEnrichedEvents } = useAppStore();

  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [editingManual, setEditingManual] = useState<GameEvent | null>(null);

  const selectedItem: EnrichedEvent | null = selectedEventId
    ? (allEnrichedEvents.find((item) => item.event.id === selectedEventId) ?? null)
    : null;

  const handleOpenCreate = () => {
    setEditingManual(null);
    setManualModalOpen(true);
  };

  const handleEditManual = (item: EnrichedEvent) => {
    setSelectedEventId(null);
    setEditingManual(item.event);
    setManualModalOpen(true);
  };

  return (
    <div className="h-full w-full overflow-hidden">
      {isMobile ? (
        <MobileLayout
          onSelectEvent={(item) => setSelectedEventId(item.event.id)}
          onOpenManualCreate={handleOpenCreate}
        />
      ) : (
        <DesktopLayout
          onSelectEvent={(item) => setSelectedEventId(item.event.id)}
          onOpenManualCreate={handleOpenCreate}
        />
      )}

      <EventDetailModal
        item={selectedItem}
        onClose={() => setSelectedEventId(null)}
        onEditManual={handleEditManual}
      />

      <ManualEventModal
        open={manualModalOpen}
        editingEvent={editingManual}
        onClose={() => setManualModalOpen(false)}
      />

      <ToastHost />
    </div>
  );
};

export const App: React.FC = () => (
  <AppProvider>
    <Shell />
  </AppProvider>
);

export default App;
