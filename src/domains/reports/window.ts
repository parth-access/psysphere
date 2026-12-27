/** A report starts a week ago, or when the student joined the batch if that's later, so nothing from before they joined counts against them. */
export const reportStart = (weekAgo: Date, enrolledAt: Date) => (enrolledAt > weekAgo ? enrolledAt : weekAgo);
