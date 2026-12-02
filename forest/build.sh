#!/bin/bash
cd /home/user/Cheat/forest
{
cat <<'H'
<!DOCTYPE html>
<html lang="uk"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">
<meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes">
<link rel="manifest" href="manifest.webmanifest"><link rel="apple-touch-icon" href="../icons/forest-192.png"><meta name="theme-color" content="#05070a">
<title>99 ночей у лісі</title>
<style>html,body{margin:0;height:100%;background:#05070a;overflow:hidden;font-family:system-ui,sans-serif;touch-action:none;-webkit-user-select:none;user-select:none}canvas#nfc{display:block;width:100vw;height:100vh}</style>
</head><body>
<script>
H
cat lib/three.min.js
echo '</script><script>'
for f in bus character monsters core gameplay ui_audio main; do [ -f src/$f.js ] && { echo "/* ---- $f ---- */"; cat src/$f.js; }; done
echo "</script><script>if('serviceWorker' in navigator&&location.protocol!=='file:')addEventListener('load',()=>navigator.serviceWorker.register('../sw.js').catch(()=>{}));</script></body></html>"
} > index.html
wc -c index.html
