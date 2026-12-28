import TopBar from '@/components/office/TopBar';
import SessionRail from '@/components/office/SessionRail';
import Stage from '@/components/office/Stage';
import ActivityPanel from '@/components/office/ActivityPanel';
import SessionDrawer from '@/components/office/SessionDrawer';
import MacDrawer from '@/components/office/MacDrawer';
import VaultDrawer from '@/components/office/VaultDrawer';
import PhoneModal from '@/components/office/PhoneModal';
import Toast from '@/components/office/Toast';
import OfficeBoot from '@/components/OfficeBoot';

// Rendered on every request (the components read the studio's language from the request headers).
export default function StudioPage() {
  return (
    <div id="app">
      <TopBar />
      <SessionRail />
      <Stage />
      <ActivityPanel />
      <SessionDrawer />
      <MacDrawer />
      <VaultDrawer />
      <PhoneModal />
      <Toast />
      <OfficeBoot />
    </div>
  );
}
