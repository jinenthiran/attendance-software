import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AuthWindowLike,
  REDIRECT_PENDING_KEY,
  classifyGoogleAuthError,
  completePendingGoogleSignIn,
  extractGoogleTokensFromUrl,
  isAndroidDevice,
  isAndroidWebView,
  isEmbeddedWebView,
  isMedianEnvironment,
  shouldUseRedirectForEnvironment,
  signInWithGoogleAdaptive,
  signOutGoogleAdaptive,
  stripGoogleTokenParamsFromUrl,
} from './mobileAuth';

function makeMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };
}

function makeDeps(overrides: Partial<{
  signInWithPopup: () => Promise<unknown>;
  signInWithRedirect: () => Promise<unknown>;
  getRedirectResult: () => Promise<{ user?: unknown } | null>;
  createGoogleCredential: (
    idToken: string | null,
    accessToken: string | null
  ) => { idToken: string | null; accessToken: string | null };
  signInWithCredential: (cred: {
    idToken: string | null;
    accessToken: string | null;
  }) => Promise<unknown>;
  signOut: () => Promise<void>;
  hasAuthenticatedUser: () => boolean;
}> = {}) {
  const calls: string[] = [];
  const deps = {
    signInWithPopup: async () => {
      calls.push('popup');
    },
    signInWithRedirect: async () => {
      calls.push('redirect');
    },
    getRedirectResult: async () => {
      calls.push('getRedirectResult');
      return null;
    },
    createGoogleCredential: (idToken: string | null, accessToken: string | null) => {
      calls.push(`cred:${idToken ?? ''}:${accessToken ?? ''}`);
      return { idToken, accessToken };
    },
    signInWithCredential: async () => {
      calls.push('signInWithCredential');
    },
    signOut: async () => {
      calls.push('signOut');
    },
    hasAuthenticatedUser: () => false,
    ...overrides,
  };
  return { deps, calls };
}

test('detects Median, Android custom-UA, and desktop Chrome correctly', () => {
  const desktopWin: AuthWindowLike = {};
  desktopWin.self = desktopWin;
  desktopWin.top = desktopWin;

  const desktopChromeNav = {
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  };
  assert.equal(isMedianEnvironment(desktopWin, desktopChromeNav), false);
  assert.equal(isAndroidDevice(desktopChromeNav), false);
  assert.equal(shouldUseRedirectForEnvironment(desktopWin, desktopChromeNav), false);

  // Even when Median strips "; wv" and "median" via Custom User Agent, Android device still routes to redirect
  const customAndroidUa = {
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  };
  assert.equal(isAndroidDevice(customAndroidUa), true);
  assert.equal(isAndroidWebView(customAndroidUa), false);
  assert.equal(shouldUseRedirectForEnvironment(desktopWin, customAndroidUa), true);

  const medianNav = {
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UP1A; wv) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36 MedianAndroid/1.0 median',
  };
  assert.equal(isMedianEnvironment(desktopWin, medianNav), true);
  assert.equal(isAndroidWebView(medianNav), true);
  assert.equal(isEmbeddedWebView(desktopWin, medianNav), true);
  assert.equal(shouldUseRedirectForEnvironment(desktopWin, medianNav), true);
});

test('desktop browser preserves signInWithPopup unchanged', async () => {
  const { deps, calls } = makeDeps();
  const win: AuthWindowLike = {};
  win.self = win;
  win.top = win;
  const nav = {
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
  };

  const outcome = await signInWithGoogleAdaptive(deps, win, nav);
  assert.deepEqual(outcome, { status: 'signed_in', method: 'popup' });
  assert.deepEqual(calls, ['popup']);
});

test('desktop popup-closed-by-user after user interaction throws clear error instead of silent fail', async () => {
  const { deps } = makeDeps({
    signInWithPopup: async () => {
      // Simulate popup staying open briefly (> 900ms) or inside iframe
      throw Object.assign(new Error('Firebase: Error (auth/popup-closed-by-user).'), {
        code: 'auth/popup-closed-by-user',
      });
    },
  });
  const iframeWin: AuthWindowLike = { self: { a: 1 }, top: { b: 2 } };
  await assert.rejects(
    () =>
      signInWithGoogleAdaptive(deps, iframeWin, {
        userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/126.0.0.0 Safari/537.36',
      }),
    /closed before sign-in finished/i
  );
});

test('immediate popup auto-close outside iframe falls back cleanly to signInWithRedirect', async () => {
  const calls: string[] = [];
  const { deps } = makeDeps({
    signInWithPopup: async () => {
      calls.push('popup');
      throw Object.assign(new Error('Firebase: Error (auth/popup-closed-by-user).'), {
        code: 'auth/popup-closed-by-user',
      });
    },
    signInWithRedirect: async () => {
      calls.push('redirect');
    },
  });
  const win: AuthWindowLike = { sessionStorage: makeMemoryStorage() };
  win.self = win;
  win.top = win;

  const outcome = await signInWithGoogleAdaptive(deps, win, {
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/126.0.0.0 Safari/537.36',
  });
  assert.deepEqual(outcome, { status: 'redirecting', method: 'redirect' });
  assert.deepEqual(calls, ['popup', 'redirect']);
  assert.ok(win.sessionStorage?.getItem(REDIRECT_PENDING_KEY));
});

test('Android device with custom Chrome UA uses signInWithRedirect directly without calling signInWithPopup', async () => {
  const { deps, calls } = makeDeps();
  const win: AuthWindowLike = { sessionStorage: makeMemoryStorage() };
  win.self = win;
  win.top = win;

  const outcome = await signInWithGoogleAdaptive(deps, win, {
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
  });
  assert.deepEqual(outcome, { status: 'redirecting', method: 'redirect' });
  assert.deepEqual(calls, ['redirect']);
});

test('Median APK uses window.median.socialLogin.google.login callback and signs in with Firebase credential', async () => {
  const { deps, calls } = makeDeps();
  const win: AuthWindowLike = {
    median: {
      socialLogin: {
        google: {
          login: ({ callback }) => {
            callback?.({
              type: 'google',
              idToken: 'id_tok_123',
              accessToken: 'acc_tok_456',
            });
          },
        },
      },
    },
  };
  win.self = win;
  win.top = win;

  const outcome = await signInWithGoogleAdaptive(deps, win, {
    userAgent: 'MedianAndroid/1.0 median',
  });
  assert.deepEqual(outcome, { status: 'signed_in', method: 'median-native' });
  assert.deepEqual(calls, ['cred:id_tok_123:acc_tok_456', 'signInWithCredential']);
});

test('Median APK waits briefly for late median_library_ready injection before signing in', async () => {
  const { deps, calls } = makeDeps();
  const win: AuthWindowLike = {};
  win.self = win;
  win.top = win;

  setTimeout(() => {
    win.gonative = {
      socialLogin: {
        google: {
          login: ({ callback }) => {
            callback?.({ idToken: 'late_id_tok' });
          },
        },
      },
    };
    win.gonative_library_ready?.();
  }, 20);

  const outcome = await signInWithGoogleAdaptive(
    deps,
    win,
    { userAgent: 'GoNativeAndroid/1.0 gonative' },
    { bridgeWaitMs: 300 }
  );
  assert.deepEqual(outcome, { status: 'signed_in', method: 'median-native' });
  assert.deepEqual(calls, ['cred:late_id_tok:', 'signInWithCredential']);
});

test('does not surface an error if authentication actually succeeded (auth.currentUser already set)', async () => {
  const { deps } = makeDeps({
    signInWithPopup: async () => {
      throw Object.assign(new Error('auth/popup-closed-by-user'), {
        code: 'auth/popup-closed-by-user',
      });
    },
    getRedirectResult: async () => {
      throw Object.assign(new Error('auth/redirect-cancelled-by-user'), {
        code: 'auth/redirect-cancelled-by-user',
      });
    },
    hasAuthenticatedUser: () => true,
  });
  const win: AuthWindowLike = { sessionStorage: makeMemoryStorage() };
  win.self = win;
  win.top = win;

  const popupOutcome = await signInWithGoogleAdaptive(deps, win, {
    userAgent: 'Mozilla/5.0 Chrome/126.0.0.0 Safari/537.36',
  });
  assert.deepEqual(popupOutcome, { status: 'signed_in', method: 'popup' });

  const redirectOutcome = await completePendingGoogleSignIn(deps, win);
  assert.deepEqual(redirectOutcome, { status: 'signed_in', method: 'redirect' });
});

test('classifies all 6 Firebase/OAuth error categories distinctly and clearly', () => {
  assert.equal(
    classifyGoogleAuthError({ code: 'auth/popup-closed-by-user' }, { insideMedian: true }).category,
    'popup-closed-by-user'
  );
  assert.equal(
    classifyGoogleAuthError({ code: 'auth/unauthorized-domain' }).category,
    'unauthorized-domain'
  );
  assert.equal(
    classifyGoogleAuthError({ code: 'auth/operation-not-allowed' }).category,
    'operation-not-allowed'
  );
  assert.equal(
    classifyGoogleAuthError({ code: 'auth/redirect-cancelled-by-user' }).category,
    'redirect-cancelled-by-user'
  );
  assert.equal(
    classifyGoogleAuthError({ code: 'auth/network-request-failed' }).category,
    'network-error'
  );
  assert.equal(
    classifyGoogleAuthError({ code: 'auth/invalid-oauth-client-id' }).category,
    'invalid-oauth-config'
  );
});

test('extracts and cleans redirectUri Google tokens from URL query or hash and clears pending marker', async () => {
  const { deps, calls } = makeDeps();
  const storage = makeMemoryStorage();
  storage.setItem(REDIRECT_PENDING_KEY, JSON.stringify({ startedAt: Date.now() }));
  let replacedUrl: string | undefined;
  const win: AuthWindowLike = {
    sessionStorage: storage,
    location: {
      href: 'https://example.com/?tab=1#id_token=hash_tok&state=s1',
      pathname: '/',
      search: '?tab=1',
      hash: '#id_token=hash_tok&state=s1',
    },
    history: {
      replaceState: (_d, _u, url) => {
        replacedUrl = String(url ?? '');
      },
    },
  };

  assert.deepEqual(extractGoogleTokensFromUrl(win.location), {
    idToken: 'hash_tok',
    accessToken: null,
    error: null,
    hasAuthParams: true,
  });

  const outcome = await completePendingGoogleSignIn(deps, win);
  assert.deepEqual(outcome, { status: 'signed_in', method: 'url-token' });
  assert.deepEqual(calls, ['cred:hash_tok:', 'signInWithCredential']);
  assert.equal(replacedUrl, '/?tab=1');
  assert.equal(storage.getItem(REDIRECT_PENDING_KEY), null);
});

test('stripGoogleTokenParamsFromUrl leaves unrelated query params untouched', () => {
  let replaced = false;
  const win: AuthWindowLike = {
    location: {
      href: 'https://example.com/?section=reports',
      pathname: '/',
      search: '?section=reports',
      hash: '',
    },
    history: {
      replaceState: () => {
        replaced = true;
      },
    },
  };
  stripGoogleTokenParamsFromUrl(win);
  assert.equal(replaced, false);
});

test('signOutGoogleAdaptive calls Firebase signOut, clears pending redirect, and invokes optional Median Google logout', async () => {
  const events: string[] = [];
  const storage = makeMemoryStorage();
  storage.setItem(REDIRECT_PENDING_KEY, JSON.stringify({ startedAt: Date.now() }));
  const win: AuthWindowLike = {
    sessionStorage: storage,
    median: {
      socialLogin: {
        google: {
          logout: async () => {
            events.push('medianLogout');
          },
        },
      },
    },
  };

  await signOutGoogleAdaptive(async () => {
    events.push('firebaseSignOut');
  }, win);
  assert.deepEqual(events, ['firebaseSignOut', 'medianLogout']);
  assert.equal(storage.getItem(REDIRECT_PENDING_KEY), null);
});
