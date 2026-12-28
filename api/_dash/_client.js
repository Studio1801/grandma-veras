// The one file that differs per client. Filled in by setup.mjs. Nothing secret goes here: passwords and keys live in Vercel.
module.exports = {
  id: process.env.STORE_PREFIX ? 'gvt' : 'gvb', // the test site has its own devices and logins
           // short, a to z only: names the cookies and tables. Never change it once the site is in use
  shop: 'Grandma Vera\'s Bakery',
  owner: 'Nathaniel',     // the first name used in "Welcome, ..."
  start: 'grandmaveras123',     // starter username
  logo: '/logo.png',
  help: 'Text Kevin at Studio 1801'
};
