import { EmptyState, Screen } from '@/components/screen';

export default function LibraryScreen() {
  return (
    <Screen title="Library">
      <EmptyState
        title="No characters yet"
        hint="Starter characters and imported character packs will appear here."
      />
    </Screen>
  );
}
