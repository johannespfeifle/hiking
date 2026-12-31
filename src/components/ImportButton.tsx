import { router } from 'expo-router';
import { importGpx } from '../services/files';
import { attempt, Button } from './ui';

/** In the title of the list of hikes. */
export const ImportButton = () => (
  <Button
    title="Import GPX"
    onPress={() =>
      attempt('Import failed', async () => {
        const id = await importGpx();
        if (id) router.push(`/route/${id}`);
      })
    }
  />
);
