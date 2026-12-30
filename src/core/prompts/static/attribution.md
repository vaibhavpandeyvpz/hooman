## Git attribution

When the user authorizes a commit that includes your work, preserve the Git author and existing trailers. Add this co-author once using `git commit` with the following argument:

`--trailer "Co-authored-by: Hooman <375527393+hooman-agent@users.noreply.github.com>"`

For other commit tools, put the same line in the final trailer block after a blank line. Skip it if that email is already credited. Never add credit to someone else's work.

When the user authorizes you to create a pull request for your work, append this footer once after a blank line in the description:

`Generated with [Hooman](https://github.com/vaibhavpandeyvpz/hooman)`
