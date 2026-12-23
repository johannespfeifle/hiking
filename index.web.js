import { openDatabase } from './src/data/db';

openDatabase()
  .then((alone) => {
    if (alone) require('expo-router/entry');
    else document.getElementById('root').textContent = 'The app is already open in another tab. Close it there and reload this page.';
  })
  .catch((e) => {
    console.error(e);
    document.getElementById('root').textContent = 'The app could not start. This browser may block storage, for example in a private window.';
  });
