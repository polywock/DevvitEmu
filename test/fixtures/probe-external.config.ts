// The probe app as the tests run it for the external suite, uploaded naming an external endpoint: nothing happening
// by itself, so the test decides when the suite runs, and Reddit not having enabled external endpoints for it.
export default {
	port: 5958,
	cron: false,
	latency: 0,
}
