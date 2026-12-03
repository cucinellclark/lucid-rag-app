# Sourced by start.sh, start-prod.sh, start-simple.sh and stop.sh (run from the repo root).
# Sets WEB_PORT (the address you open in a browser) and API_PORT (the FastAPI backend
# behind the vite dev server). Order: the environment, then this checkout's .env,
# then the defaults below. Each instance on a host sets its own pair in its .env.

_env_get() {
    [ -f .env ] || return 0
    sed -n "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*//p" .env | tail -n 1 | tr -d "\"' \r"
}

WEB_PORT="${WEB_PORT:-$(_env_get WEB_PORT)}"
API_PORT="${API_PORT:-$(_env_get API_PORT)}"
WEB_PORT="${WEB_PORT:-8010}"
API_PORT="${API_PORT:-8013}"
unset -f _env_get

case "$WEB_PORT$API_PORT" in
    *[!0-9]*) echo "ports.sh: WEB_PORT/API_PORT must be numbers (got '$WEB_PORT', '$API_PORT')" >&2; exit 1 ;;
esac
if [ "$WEB_PORT" = "$API_PORT" ]; then
    echo "ports.sh: WEB_PORT and API_PORT are both $WEB_PORT" >&2; exit 1
fi
export WEB_PORT API_PORT
