# Grencheck version 1.0.0 PowerShell commands

## Step 1: Open PowerShell and set the Node.js path

```
$env:Path = "C:\Users\onbizgladyslacia\nodejs\node-v24.22.1-win-x64;$env:Path"
node -v
npm.cmd -v
```

## Step 2: Go to your project folder

```
cd "C:\Users\onbizgladyslacia\OneDrive\Documents\GitHub\@gladys-lacia\gladys-lacia.github.io\dev\grenchek-dev"
Get-ChildItem -Recurse -Name
```

## Step 3: Create `.gitignore`

```
@'
node_modules/
android/
www/index.html
'@ | Set-Content -Encoding ascii .gitignore
```

## Step 4: Create `capacitor.config.json`

```
@'
{
  "appId": "com.ding.grenchek",
  "appName": "Grenchek",
  "webDir": "www",
  "plugins": {
    "CapacitorHttp": {
      "enabled": true
    }
  }
}
'@ | Set-Content -Encoding ascii capacitor.config.json
```

## Step 5: Create `package.json`

```
@'
{
  "name": "grenchek-dev",
  "version": "1.0.0",
  "private": true,
  "dependencies": {
    "@capacitor/android": "^8",
    "@capacitor/core": "^8",
    "@capacitor/network": "^8"
  },
  "devDependencies": {
    "@capacitor/cli": "^8"
  }
}
'@ | Set-Content -Encoding ascii package.json
```

## Step 6: Generate `package-lock.json`

```
npm.cmd install --package-lock-only
```

## Step 7: Audit only the app's own dependencies

```
npm.cmd audit --omit=dev
```

## Step 8: Git commit and push

## Step 9: Build the APK on GitHub
