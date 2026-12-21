/** Opens the person's own mail app with the message written. They check it and press send. */
export const mailLink = (subject: string, body: string, to = '') =>
  `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replace(/\r?\n/g, '\r\n'))}`;
