.PHONY: check full

check:
	npx biome ci
	npm run check:invariants
	npm run check:surface
	npm run check:version
	npm test
	npm run build
	npm run check:dist
	npm run check:syntax

full: check
	npm run test:e2e
