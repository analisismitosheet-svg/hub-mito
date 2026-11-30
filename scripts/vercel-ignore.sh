#!/usr/bin/env bash
# Ignored Build Step de Vercel (vercel.json → ignoreCommand).
#   exit 0 = NO compilar (el push solo tocó mockups, docs, sql, etc.)
#   exit 1 = compilar
# Ante cualquier duda (sin git, sin el deploy anterior en el clon) compila:
# un código de salida raro hace FALLAR el deploy en Vercel.
[ -n "$VERCEL_GIT_PREVIOUS_SHA" ] || exit 1
git rev-parse --git-dir >/dev/null 2>&1 || exit 1
git cat-file -e "${VERCEL_GIT_PREVIOUS_SHA}^{commit}" 2>/dev/null || exit 1
if git diff --quiet "$VERCEL_GIT_PREVIOUS_SHA" HEAD -- . \
  ':!mockups' ':!docs' ':!sql' ':!puente-sql' ':!contador-camaras' ':!manuales' ':!supabase'; then
  echo "Solo cambiaron archivos que no van en el hub: no se compila."
  exit 0
fi
exit 1
