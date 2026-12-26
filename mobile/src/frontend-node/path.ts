/** Node's `path` for frontend files on the phone (metro.config.js): the browser port of Node's POSIX path. */
import path from 'path-browserify';

export default path;
export const { basename, dirname, extname, join, relative, resolve, isAbsolute, normalize, sep, posix } = path;
