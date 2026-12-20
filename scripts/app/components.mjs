// Base, connection, webhook, RPCs and the general app files.
import { EVENTS, multi, strip } from './fields.mjs';
import {
  authorization, baseUrl, DEFAULT_BASE_URL, errors, NOTIFICATION_READ, NOTIFICATION_WRITE, pagedList, prop, SANITIZE, valid
} from './iml.mjs';
import { webhookOutput } from './modules.mjs';

/** What the upload needs to create the app. */
export const APP = {
  name: 'netlicensing',
  label: 'NetLicensing',
  description: 'Labs64 NetLicensing is a license and entitlement management platform. Manage products, licensees and licenses, validate licenses and react to events.',
  theme: '#E14817', // Labs64 brand ember, see the netlicensing.io DESIGN.md
  language: 'en'
};

export const base = {
  baseUrl: baseUrl('connection'),
  headers: { Accept: 'application/json', Authorization: authorization('connection') },
  response: { error: errors },
  log: { sanitize: SANITIZE }
};

export const connection = {
  id: 'netlicensing',
  label: 'NetLicensing API key',
  params: [
    {
      name: 'apiKey', type: 'password', label: 'API Key', required: true,
      help: 'Create an API key in the [NetLicensing Console](https://ui.netlicensing.io/#/settings). Its role decides which modules work; use the lowest one that is enough.'
    },
    {
      name: 'baseUrl', type: 'text', label: 'Base URL', advanced: true, default: DEFAULT_BASE_URL,
      validate: { pattern: '^https://[^\\s?#@]*[^\\s?#@/]$' },
      help: 'Change only for a dedicated or Enterprise endpoint, or a NetLicensing Agent reachable over https. Your API key is sent to this address.'
    }
  ],
  communication: {
    // A connection does not inherit Base, so this request carries everything itself.
    // Every role may list products, so validation-only keys pass too.
    url: `${baseUrl('parameters')}/product`,
    method: 'GET',
    qs: { filter: 'page=0;items=1' },
    headers: { Accept: 'application/json', Authorization: authorization('parameters') },
    response: { valid, error: errors, metadata: { type: 'text', value: 'NetLicensing API key' } },
    log: { sanitize: SANITIZE }
  }
};

export const webhook = {
  id: 'netlicensing',
  label: 'NetLicensing notifications',
  params: strip([
    multi('events', 'Events', EVENTS, {
      required: true,
      default: ['LICENSE_CREATED'],
      help: 'NetLicensing may not send Licensee created for licensees created through the API. Registering needs an ADMIN API key.'
    })
  ]),
  communication: { output: webhookOutput },
  attach: {
    url: '/notification',
    method: 'POST',
    type: 'urlencoded',
    body: {
      name: "Make.com ({{join(parameters.events, ',')}})",
      events: "{{join(parameters.events, ',')}}",
      protocol: 'WEBHOOK',
      endpoint: '{{webhook.url}}',
      payload: '{$}'
    },
    log: { sanitize: [...SANITIZE, ...NOTIFICATION_WRITE] },
    response: { valid, data: { externalHookId: `{{${prop('body.items.item[1]', 'number')}}}` } }
  },
  detach: { url: '/notification/{{encodeURL(webhook.externalHookId)}}', method: 'DELETE', response: { valid } }
};

const named = (extra = []) => {
  const name = prop('item', 'name');
  const details = [prop('item', 'number'), ...extra.map((field) => prop('item', field))]
    .map((value, i) => (i === 0 ? value : `if(${value}, ', ' + ${value}, '')`)).join(' + ');
  return `{{if(${name}, ${name} + ' (' + ${details} + ')', ${prop('item', 'number')})}}`;
};

const rpc = (label, path, output, secrets) => ({
  label,
  communication: {
    ...pagedList(path),
    ...(secrets && { log: { sanitize: [...SANITIZE, ...secrets] } }),
    response: {
      valid,
      iterate: '{{body.items.item}}',
      limit: 500,
      output: { label: output, value: `{{${prop('item', 'number')}}}` }
    }
  },
  params: []
});

export const rpcs = {
  listProducts: rpc('List products', '/product', named()),
  listProductModules: rpc('List product modules', '/productmodule', named()),
  listLicenseTemplates: rpc('List license templates', '/licensetemplate', named()),
  listLicensees: rpc('List licensees', '/licensee', named()),
  // Licenses often share a name, so their licensee helps to tell them apart.
  listLicenses: rpc('List licenses', '/license', named(['licenseeNumber'])),
  listBundles: rpc('List bundles', '/bundle', named()),
  listNotifications: rpc('List notifications', '/notification', named(), NOTIFICATION_READ),
  listTransactions: rpc('List transactions', '/transaction',
    `{{${prop('item', 'number')} + ' (' + ifempty(${prop('item', 'source')}, '-') + ', ' + ifempty(${prop('item', 'datecreated')}, '-') + ')'}}`)
};
