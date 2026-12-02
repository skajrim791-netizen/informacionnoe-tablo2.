import { useEffect, useState } from 'react';
import { AdminPanel } from './components/AdminPanel';
import { DisplayPage } from './components/DisplayPage';
import { TvDisplay } from './components/TvDisplay';
import { useBoardStore } from './hooks/useBoardStore';
import { AppView } from './types/board';

function isDisplayRoute(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.pathname.replace(/\/+$/, '') === '/display';
}

function getInitialView(): AppView {
  if (typeof window === 'undefined') return 'tv';
  const hash = window.location.hash.toLowerCase();
  if (hash === '#admin') return 'admin';
  if (hash === '#tv') return 'tv';
  return window.innerWidth < 768 ? 'admin' : 'tv';
}

export default function App() {
  const [view, setView] = useState<AppView>(getInitialView);
  const {
    state,
    storageError,
    applyRestoredState,
    addAnnouncement,
    updateAnnouncement,
    deleteAnnouncement,
    setDisplayMode,
    addVideo,
    deleteVideo,
    setActiveVideoIndex,
    nextVideo,
    prevVideo,
    setTickerText,
    resetToDefaults,
    addPersonnel,
    updatePersonnel,
    updatePersonnelBirthday,
    deletePersonnel,
    saveDutyGroup,
    deleteDutyGroup,
    dismissRssNews,
    refreshRssNews,
    saveDailySchedule,
    clearDailySchedule,
    addPhotos,
    updatePhoto,
    deletePhoto,
    addBattalionEvent,
    updateBattalionEvent,
    deleteBattalionEvent,
  } = useBoardStore();

  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash.toLowerCase();
      if (hash === '#admin') setView('admin');
      if (hash === '#tv') setView('tv');
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  if (isDisplayRoute()) {
    return (
      <DisplayPage
        state={state}
        onNextVideo={nextVideo}
        onPrevVideo={prevVideo}
      />
    );
  }

  const switchView = (nextView: AppView) => {
    setView(nextView);
    window.history.replaceState(null, '', `#${nextView}`);
  };

  if (view === 'tv') {
    return (
      <TvDisplay
        state={state}
        onSetDisplayMode={setDisplayMode}
        onNextVideo={nextVideo}
        onPrevVideo={prevVideo}
        onSelectVideo={setActiveVideoIndex}
        onOpenAdmin={() => switchView('admin')}
      />
    );
  }

  return (
    <AdminPanel
      state={state}
      storageError={storageError}
      onStateRestored={applyRestoredState}
      onAddAnnouncement={addAnnouncement}
      onUpdateAnnouncement={updateAnnouncement}
      onDeleteAnnouncement={deleteAnnouncement}
      onSetDisplayMode={setDisplayMode}
      onAddVideo={addVideo}
      onDeleteVideo={deleteVideo}
      onSelectVideo={setActiveVideoIndex}
      onSetTickerText={setTickerText}
      onResetDefaults={resetToDefaults}
      onAddPersonnel={addPersonnel}
      onUpdatePersonnel={updatePersonnel}
      onUpdatePersonnelBirthday={updatePersonnelBirthday}
      onDeletePersonnel={deletePersonnel}
      onSaveDutyGroup={saveDutyGroup}
      onDeleteDutyGroup={deleteDutyGroup}
      onDismissRssNews={dismissRssNews}
      onRefreshRssNews={refreshRssNews}
      onSaveDailySchedule={saveDailySchedule}
      onClearDailySchedule={clearDailySchedule}
      onAddPhotos={addPhotos}
      onUpdatePhoto={updatePhoto}
      onDeletePhoto={deletePhoto}
      onAddBattalionEvent={addBattalionEvent}
      onUpdateBattalionEvent={updateBattalionEvent}
      onDeleteBattalionEvent={deleteBattalionEvent}
      onOpenTv={() => void switchView('tv')}
    />
  );
}
