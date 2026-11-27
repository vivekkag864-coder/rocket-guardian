# Facebook Login setup (Rocket Guardian)

Facebook Login is built in, but it stays switched off until you complete the
steps below. Until then the button tells players to use Google or play as a
guest, and nothing breaks.

There are three places to fill in. None of them are in the game code.

| What | Where it goes | Secret? |
|---|---|---|
| App ID | `facebook.properties` (Android project root) **and** server `FACEBOOK_APP_ID` | No (public) |
| Client Token | `facebook.properties` | No (ships in the app, like every Facebook-enabled app) |
| App Secret | Server `FACEBOOK_APP_SECRET` **only** | **Yes.** Never put it in the app or in Git. |

## 1. Create the Meta app

1. Go to <https://developers.facebook.com/apps> and sign in.
2. **Create app**. Choose the use case **Authenticate and request data from
   users with Facebook Login**. (Meta renames these screens from time to
   time. Pick whichever option adds Facebook Login to an app.)
3. Name it **Rocket Guardian** and use your contact email.
4. Under **Use cases > Authentication and account creation > Customize**,
   check that **public_profile** is listed. That is the only permission the
   game asks for, so it needs no App Review.

## 2. Copy the three values

- **App ID** and **App Secret**: **App settings > Basic**. Press **Show** to
  reveal the secret.
- **Client Token**: **App settings > Advanced > Security > Client token**.

## 3. Add the Android platform

**App settings > Basic > + Add platform > Android**, then fill in:

- **Package name**: `com.stardeender` (the `applicationId` in `app/build.gradle`)
- **Class name**: `com.codex.rocketguardian.MainActivity`
- **Key hashes**. Add all three of these:
  1. **Play App Signing key** (the key Google signs your store app with).
     Play Console > your app > **Test and release > App integrity > App
     signing**. Copy the **SHA-1**, then on your computer:

     ```
     echo YOUR_SHA1_WITHOUT_COLONS | xxd -r -p | openssl base64
     ```

     On Windows without `xxd`, paste the SHA-1 into any "hex to base64"
     converter that runs offline, or use PowerShell:

     ```
     $h="YOUR_SHA1_WITHOUT_COLONS"; [Convert]::ToBase64String(($h -split '(..)' -ne '' | % {[byte]("0x$_")}))
     ```
  2. **Upload key** (the `.jks` you build release bundles with):

     ```
     keytool -exportcert -alias YOUR_ALIAS -keystore path\to\upload.jks | openssl sha1 -binary | openssl base64
     ```
  3. **Debug key**, for testing from Android Studio:

     ```
     keytool -exportcert -alias androiddebugkey -keystore %USERPROFILE%\.android\debug.keystore -storepass android | openssl sha1 -binary | openssl base64
     ```
- Turn on **Single Sign On**.

If login fails with "Invalid key hash", the error message shows the hash
Facebook received. Add that exact hash too.

## 4. Policy URLs (required before going Live)

**App settings > Basic**:

- **Privacy Policy URL**: where your `privacy.html` is hosted (your game server
  serves it at `https://YOUR-SERVER/privacy.html`).
- **Terms of Service URL**: `https://YOUR-SERVER/terms.html`
- **User data deletion**: choose **Data deletion instructions URL** and enter
  `https://YOUR-SERVER/delete-account.html`. In-game deletion
  (Settings > Account & sign-in > Delete my account) removes the Facebook link
  from the server.
- **App icon** (1024×1024) and **Category: Games**.

Then switch the app from **Development** to **Live** at the top of the
dashboard. In Development mode only people with a role on the app can log in.

## 5. Put the values in place

**Android project.** Copy `facebook.properties.example` to `facebook.properties`
(next to `settings.gradle`) and fill it in:

```
appId=123456789012345
clientToken=0123456789abcdef0123456789abcdef
```

Add `facebook.properties` to `.gitignore`. It isn't secret, but keeping it out of
Git keeps it tidy. Rebuild. `BuildConfig.FACEBOOK_ENABLED` becomes `true`.

**Game server.** Set these environment variables (on Render: Dashboard >
your service > Environment):

```
FACEBOOK_APP_ID=123456789012345
FACEBOOK_APP_SECRET=the-app-secret
```

Restart the server. Its log line `Facebook Login is off` disappears, and the
game shows the Facebook button as working.

## 6. Check it

1. Install a build signed with one of the keys whose hash you added.
2. Tap **Continue with Facebook**. Facebook's own screen opens (the Facebook
   app if installed, otherwise a secure browser tab).
3. After you accept, you land back in the game as a pilot. Open
   Settings > Account & sign-in: Facebook shows your name.

## How it stays secure

- The app asks only for `public_profile`. It never sees a Facebook password and
  never posts anything.
- The server checks every token with Meta's `debug_token` endpoint, using
  your app's own credentials. The token must be valid, must be issued to
  **your** App ID, must be a user token and must not be expired. The server
  then reads the user id with an `appsecret_proof`. A token made for any other
  app is refused.
- The Facebook user id is stored only as a one-way hash. The access token is
  never stored, not on the server and not on the phone by the game.
- The Facebook SDK's automatic app-event logging and advertiser-id collection
  are switched off in the manifest. It is used only to sign in.
- A Facebook account belongs to at most one pilot. Linking one that already has
  a pilot is refused. Pilots are never merged.
