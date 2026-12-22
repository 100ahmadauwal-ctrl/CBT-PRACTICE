/**
 * Literature in English: 40 new live-exam questions in the pattern of the JAMB UTME 2015 paper.
 * Same 2015 set texts and prescribed poems, plus drama and poetry techniques, literary terms and unseen extracts.
 * The questions are new, so students will not have met them in the 2015 practice paper.
 * The unseen prose, drama and poetry extracts were written for this set.
 * Import: npm run import:exam-set -- literature-2015-style
 *
 * Each question: [topic, text, [A, B, C, D], answer, explanation]. The correct option is written first;
 * balanceAnswers spreads the answers evenly over A, B, C and D (the same on every run).
 */
const DRAMA = 'Types of Drama and Dramatic Techniques';
const OWU = 'Femi Osofisan: Women of Owu';
const TEMPEST = 'William Shakespeare: The Tempest';
const PRIME = 'Asare Konadu: A Woman in Her Prime';
const HIBISCUS = 'Chimamanda Ngozi Adichie: Purple Hibiscus';
const OLDMAN = 'Ernest Hemingway: The Old Man and the Sea';
const POETRY = 'Types of Poetry and Poetic Devices';
const AFRICAN = 'Prescribed African Poems';
const NON_AFRICAN = 'Prescribed Non-African Poems';
const TERMS = 'General Literary Terms and Principles';
const UNSEEN_PROSE = 'Unseen Prose and Drama Extracts';
const UNSEEN_POETRY = 'Unseen Poetry Extracts';

const RAIN = '“The rain had not stopped for three days. Mama sat by the window, counting the drops as if each one carried a debt she could never pay. Outside, the road to the market had become a brown river, and the children who used to race along it stood silent at the doorways, watching the water carry away the season’s yams.”';
const CHIEF = 'CHIEF: <i>(to the crowd)</i> I have served this village for thirty years. Who among you can say I took one kobo that was not mine?<br><i>(Aside)</i> If only they knew where the road money went.';
const DRUM = '“The old drum sleeps in the corner now,<br>its skin cracked like the farmer’s heel;<br>no hand remembers the festival songs<br>it once taught the moon to dance.”';

module.exports = {
  bank: 'Week One Examination',
  bankDescription: 'Week one live examination.',
  source: 'Literature in English, JAMB 2015 pattern',
  subjects: [
    {
      code: 'LIT',
      balanceAnswers: true,
      questions: [
        // Drama: types and techniques
        [DRAMA, 'A speech in which a character alone on stage reveals his innermost thoughts to the audience is', ['a soliloquy', 'an aside', 'a prologue', 'an epilogue'], 'A', 'A soliloquy is spoken by a character alone on stage, voicing private thoughts.'],
        [DRAMA, 'When the audience knows something that a character on stage does not know, the device is', ['dramatic irony', 'flashback', 'foreshadowing', 'comic relief'], 'A', 'Dramatic irony arises from the gap between what the audience knows and what a character knows.'],
        [DRAMA, 'The point of greatest tension in a play, where the conflict reaches its turning point, is the', ['climax', 'exposition', 'denouement', 'prologue'], 'A', 'The climax is the turning point of the conflict; the denouement follows it.'],
        [DRAMA, 'A play that relies on exaggerated situations, horseplay and improbable events to make the audience laugh is a', ['farce', 'tragedy', 'melodrama', 'masque'], 'A', 'Farce uses ridiculous situations and physical comedy to provoke laughter.'],

        // Femi Osofisan: Women of Owu
        [OWU, 'Osofisan’s Women of Owu is an adaptation of', ['Euripides’ The Trojan Women', 'Sophocles’ Oedipus Rex', 'Aeschylus’ Agamemnon', 'Shakespeare’s Macbeth'], 'A', 'Osofisan re-tells Euripides’ The Trojan Women in a Yoruba setting.'],
        [OWU, 'Women of Owu is set in the aftermath of the', ['destruction of Owu by the Allied Forces', 'British conquest of Lagos', 'Nigerian civil war', 'collapse of the Oyo Empire’s trade routes'], 'A', 'The play opens after the Allied Forces have sacked the city of Owu.'],
        [OWU, 'Through the laments of its women, Women of Owu mainly portrays', ['the suffering that war brings on women and children', 'the glory of military conquest', 'the joys of royal marriage', 'the rewards of trade between cities'], 'A', 'The defeated city’s women bear the cost of war: death, enslavement and loss of their children.'],

        // William Shakespeare: The Tempest
        [TEMPEST, 'In The Tempest, Prospero’s dukedom of Milan was taken from him by his brother', ['Antonio', 'Sebastian', 'Alonso', 'Gonzalo'], 'A', 'Antonio, with the help of Alonso, King of Naples, usurped Prospero’s dukedom.'],
        [TEMPEST, 'In The Tempest, Ferdinand is the son of', ['Alonso, King of Naples', 'Antonio, Duke of Milan', 'Gonzalo, the old councillor', 'Sebastian, Alonso’s brother'], 'A', 'Ferdinand is the prince of Naples, son of King Alonso.'],
        [TEMPEST, 'Before Prospero came to the island, Ariel had been imprisoned in a cloven pine by', ['Sycorax', 'Caliban', 'Antonio', 'Miranda'], 'A', 'The witch Sycorax, Caliban’s mother, confined Ariel in a cloven pine; Prospero freed him.'],
        [TEMPEST, 'In The Tempest, Stephano is a drunken', ['butler', 'jester', 'boatswain', 'councillor'], 'A', 'Stephano is Alonso’s drunken butler; Trinculo is the jester.'],
        [TEMPEST, 'At the end of The Tempest, Prospero', ['gives up his magic and forgives his enemies', 'drowns Antonio and Sebastian', 'makes Caliban ruler of Milan', 'remains on the island with Ariel'], 'A', 'Prospero abjures his magic, pardons his enemies and prepares to return to Milan.'],

        // Asare Konadu: A Woman in Her Prime
        [PRIME, 'Pokuwaa’s main problem in A Woman in Her Prime is', ['her inability to have a child', 'her poverty', 'a land dispute with her husband', 'her conflict with the colonial authorities'], 'A', 'The novel follows Pokuwaa’s long quest for a child.'],
        [PRIME, 'A Woman in Her Prime is set in a rural community in', ['Ghana', 'Nigeria', 'Kenya', 'Senegal'], 'A', 'Asare Konadu sets the novel among the Akan of Ghana.'],

        // Chimamanda Ngozi Adichie: Purple Hibiscus
        [HIBISCUS, 'The narrator of Purple Hibiscus is', ['Kambili', 'Jaja', 'Aunty Ifeoma', 'Amaka'], 'A', 'The story is told in the first person by fifteen-year-old Kambili.'],
        [HIBISCUS, 'In Purple Hibiscus, the newspaper owned by Eugene Achike is', ['the Standard', 'the Guardian', 'the Herald', 'the Tribune'], 'A', 'Eugene owns the Standard, edited by Ade Coker.'],
        [HIBISCUS, 'In Purple Hibiscus, Eugene Achike dies from', ['poison his wife puts in his tea', 'a letter bomb sent to his office', 'a car accident on the way to Nsukka', 'a long illness'], 'A', 'Beatrice poisons his tea; Jaja takes the blame and goes to prison.'],
        [HIBISCUS, 'In Purple Hibiscus, the purple hibiscus from Aunty Ifeoma’s garden symbolises', ['freedom', 'wealth', 'sorrow', 'strict religious obedience'], 'A', 'Jaja brings the rare purple hibiscus home as a sign of the freedom he found at Nsukka.'],

        // Ernest Hemingway: The Old Man and the Sea
        [OLDMAN, 'At the start of The Old Man and the Sea, Santiago has gone without taking a fish for', ['eighty-four days', 'forty days', 'twelve days', 'one hundred days'], 'A', 'He has fished eighty-four days without a catch.'],
        [OLDMAN, 'Manolin stops fishing with Santiago because', ['his parents believe the old man is unlucky', 'Santiago dismisses him', 'he falls ill', 'he goes to school in Havana'], 'A', 'His parents call Santiago salao, the worst form of unlucky, and send the boy to another boat.'],
        [OLDMAN, 'The baseball player Santiago admires most is', ['Joe DiMaggio', 'Babe Ruth', 'Jackie Robinson', 'Lou Gehrig'], 'A', 'Santiago thinks of “the great DiMaggio” to give himself courage.'],
        [OLDMAN, 'When Santiago returns to the harbour, the marlin', ['has been reduced to a skeleton by sharks', 'is sold at a great price', 'is still alive', 'has been taken by Manolin'], 'A', 'Sharks devour the fish on the way home, leaving only its skeleton.'],

        // Poetry: types and devices
        [POETRY, 'The use of words whose sounds imitate their meaning, such as “buzz” and “hiss”, is', ['onomatopoeia', 'assonance', 'alliteration', 'hyperbole'], 'A', 'Onomatopoeic words sound like what they describe.'],
        [POETRY, 'A poem of fourteen lines with a fixed rhyme scheme is a', ['sonnet', 'ballad', 'ode', 'limerick'], 'A', 'The sonnet has fourteen lines, usually in iambic pentameter.'],
        [POETRY, 'A poem written to mourn the dead is', ['an elegy', 'an epic', 'a ballad', 'a lyric'], 'A', 'An elegy laments a death.'],

        // Prescribed African poems
        [AFRICAN, 'Syl Cheney-Coker, the author of Myopia, is a poet from', ['Sierra Leone', 'Ghana', 'Kenya', 'Nigeria'], 'A', 'Syl Cheney-Coker is Sierra Leonean.'],
        [AFRICAN, 'Gbemisola Adeoti, the author of Hard Lines, is a poet from', ['Nigeria', 'Sierra Leone', 'Kenya', 'Ghana'], 'A', 'Gbemisola Adeoti is a Nigerian poet and scholar.'],

        // Prescribed non-African poems
        [NON_AFRICAN, '“This bed thy centre is, these walls, thy sphere.” In this line from Donne’s The Sun Rising, the speaker suggests that', ['the lovers’ room is a whole world in itself', 'the sun should leave the lovers alone forever', 'the lovers are prisoners in their room', 'the world revolves around the sun'], 'A', 'The speaker makes the lovers’ room the centre of the universe for the sun to shine on.'],
        [NON_AFRICAN, 'In Raleigh’s The Soul’s Errand, the soul is sent out to', ['expose the falseness of the court, the church and other institutions', 'praise the court and the church', 'seek forgiveness for the body', 'comfort the dying'], 'A', 'The soul is told to “give the lie” to the world’s institutions.'],
        [NON_AFRICAN, 'Besides the Euphrates, the Congo and the Nile, the river named in Hughes’s The Negro Speaks of Rivers is the', ['Mississippi', 'Niger', 'Thames', 'Amazon'], 'A', 'The persona hears “the singing of the Mississippi when Abe Lincoln went down to New Orleans”.'],
        [NON_AFRICAN, '“Man is his own star.” In Fletcher’s Upon an Honest Man’s Fortune, this line means that', ['a person’s fate depends on his own character and conduct', 'the stars decide every person’s destiny', 'men should study the stars', 'fame is the highest reward of honesty'], 'A', 'The honest man commands his own fate, so he need not look to the stars.'],

        // General literary terms
        [TERMS, 'The character who opposes the hero in a literary work is the', ['antagonist', 'protagonist', 'narrator', 'foil'], 'A', 'The antagonist works against the protagonist.'],
        [TERMS, 'A story in which characters and events stand for abstract ideas or moral qualities is', ['an allegory', 'a biography', 'a satire', 'an autobiography'], 'A', 'In an allegory, characters and events carry a second, symbolic meaning.'],
        [TERMS, 'The time and place in which the events of a story take place is the', ['setting', 'plot', 'theme', 'diction'], 'A', 'Setting is the when and where of a story.'],

        // Unseen prose and drama extracts
        [UNSEEN_PROSE, `${RAIN}<br>The mood of the passage above is`, ['gloomy', 'joyful', 'humorous', 'triumphant'], 'A', 'Endless rain, debt, silent children and lost yams create a gloomy mood.'],
        [UNSEEN_PROSE, `${RAIN}<br>“the road to the market had become a brown river” is an example of`, ['metaphor', 'simile', 'onomatopoeia', 'alliteration'], 'A', 'The road is called a river directly, without “like” or “as”: a metaphor.'],
        [UNSEEN_PROSE, `${CHIEF}<br>The extract above reveals the Chief as`, ['hypocritical', 'honest', 'generous', 'humble'], 'A', 'His aside shows he took the road money while publicly claiming honesty.'],

        // Unseen poetry extracts
        [UNSEEN_POETRY, `${DRUM}<br>The dominant figure of speech in the second line of the extract above is`, ['simile', 'metaphor', 'hyperbole', 'oxymoron'], 'A', 'The drum’s skin is compared to the farmer’s heel using “like”.'],
        [UNSEEN_POETRY, `${DRUM}<br>“it once taught the moon to dance” is an example of`, ['personification', 'euphemism', 'litotes', 'irony'], 'A', 'The drum and the moon are given human actions: teaching and dancing.'],
        [UNSEEN_POETRY, `${DRUM}<br>The tone of the extract above is`, ['nostalgic', 'angry', 'comic', 'triumphant'], 'A', 'The persona looks back with longing to the drum’s festival days.'],
      ],
    },
  ],
};
