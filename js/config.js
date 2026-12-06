// Site settings. Apple Music needs a "developer token" from Apple (requires an Apple Developer account).
// Fill in ONE of these once the account exists:
//  - developerToken: a token made from your Apple MusicKit key (lasts up to 6 months), or
//  - tokenUrl: a web address that returns {"token": "..."} (so the token can renew itself).
export default {
  appleMusic: {
    developerToken: '',
    tokenUrl: '',
    appName: 'PocketMP3',
    build: '2.0'
  }
};
