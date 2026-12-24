/**
 * lib/google.js — the two Google services the app uses. Loading all of
 * googleapis (hundreds of services) takes seconds and 100 MB more.
 */
const { gmail, auth } = require('googleapis/build/src/apis/gmail');
const { oauth2 } = require('googleapis/build/src/apis/oauth2');

module.exports = { google: { gmail, oauth2, auth } };
