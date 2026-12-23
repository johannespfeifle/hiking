import { Redirect } from 'expo-router';

/** Only exists for the Record button in the tab bar, which never opens this screen. */
export default function Record() {
  return <Redirect href="/" />;
}
