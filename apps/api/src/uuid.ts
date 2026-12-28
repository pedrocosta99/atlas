const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;

/** O Postgres daria erro ao comparar um uuid com outro texto. Este nunca existe. */
export const toUuid = (id: string) =>
  UUID.test(id) ? id : '00000000-0000-0000-0000-000000000000';
